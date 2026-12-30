import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { countAdvert } from "../../advert-views.ts";
import { audit } from "../../audit.ts";
import { sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn, staff } from "../../http.ts";
import { addressOf } from "../../limits.ts";
import { notify } from "../../notify.ts";
import { refundUnused } from "../../payments.ts";
import { settings } from "../../settings.ts";
import { refuseClaimed } from "../staff.ts";
import { isOn } from "./features.ts";

export function campaigns(app: FastifyInstance) {
  const { db } = app;

  // Advertising -------------------------------------------------------------

  app.get("/campaigns", async (request) => {
    const person = signedIn(request);
    if (!(await isOn(db, "advertising"))) return { open: false, items: [] };
    const items = await db
      .selectFrom("campaign")
      .where("accountId", "=", person.id)
      .select([
        "id",
        "offerId",
        "businessId",
        "headline",
        "body",
        "picture",
        "videoId",
        "videoState",
        "videoReason",
        "opens",
        "status",
        "pausedReason",
        "isProject",
        "budgetPaise",
        "dailyPaise",
        "spentPaise",
        "viewPaise",
        "clickPaise",
        "startsAt",
        "endsAt",
      ])
      .select((eb) => [
        sql<number>`(select coalesce(sum(clicks), 0)::int from campaign_day d where d.campaign_id = ${eb.ref("campaign.id")})`.as(
          "clicks",
        ),
        sql<number>`(select coalesce(sum(views), 0)::int from campaign_day d where d.campaign_id = ${eb.ref("campaign.id")})`.as(
          "views",
        ),
        sql<number>`(select coalesce(sum(contacts), 0)::int from campaign_day d where d.campaign_id = ${eb.ref("campaign.id")})`.as(
          "contacts",
        ),
        sql<number>`(select coalesce(sum(spent_paise), 0)::float8 from campaign_day d where d.campaign_id = ${eb.ref("campaign.id")}
          and d.day = (now() at time zone 'Asia/Kolkata')::date)`.as("spentTodayPaise"),
      ])
      .orderBy("id", "desc")
      .execute();
    return { open: true, items, viewPaise: settings.adverts.viewPaise };
  });

  app.patch("/campaigns/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const { status } = z.object({ status: z.enum(["running", "paused", "ended"]) }).parse(request.body);
    return change(request, async (trx, person) => {
      const from =
        status === "running"
          ? ["paused"]
          : status === "paused"
            ? ["running"]
            : ["draft", "checking", "running", "paused"];
      const row = await trx
        .updateTable("campaign")
        .set({ status, ...(status === "running" && { pausedReason: null }) })
        .where("id", "=", id)
        // Adverts for a property are over: sponsored places took their part.
        .$if(status === "running", (query) => query.where("businessId", "is not", null))
        .where("accountId", "=", person.id)
        .where("status", "in", from)
        .returning(["id", "status", "spentPaise"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      if (status === "ended") await asSystem(() => refundUnused(trx, id, "The advert was ended by its owner"));
      return row;
    });
  });

  /** Sent by the page when the advert was in view. Says nothing about whether it counted. */
  app.post("/adverts/:id/seen", { config: { who: "anyone" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { token } = z.object({ token: z.string().regex(/^[0-9a-f]{32}$/) }).parse(request.body);
    await limit(db, `advert-seen:${addressOf(request)}`, 300, 3600);
    if (await isOn(db, "advertising")) await countAdvert(db, request, id, token);
    return reply.status(204).send();
  });

  app.post("/staff/campaigns/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ approve: z.boolean(), reason: z.string().trim().min(5).max(500) }).parse(request.body);
    return change(request, async (trx, person) => {
      await refuseClaimed(trx, person, "campaigns", id);
      // The reviewer has to see the video first.
      const video = await trx.selectFrom("campaign").where("id", "=", id).select("videoState").executeTakeFirst();
      if (body.approve && video?.videoState === "checking") throw new AppError("WRONG_STEP");
      const row = await trx
        .updateTable("campaign")
        .set({ status: body.approve ? "running" : "refused" })
        .where("id", "=", id)
        .where("status", "=", "checking")
        .where("accountId", "!=", person.id)
        .returning(["id", "status", "accountId"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, `campaign.${row.status}`, { type: "campaign", id }, body.reason);
      if (!body.approve) {
        await asSystem(() => refundUnused(trx, id, "The advert was refused"));
        await notify(trx, row.accountId, "offers", "campaign_stopped", `campaign:${id}`, { reason: body.reason });
      }
      return row;
    });
  });
}
