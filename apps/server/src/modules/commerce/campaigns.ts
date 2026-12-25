import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { countAdvert, pickAdvert } from "../../advert-views.ts";
import { audit } from "../../audit.ts";
import { type Db, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn, staff } from "../../http.ts";
import { addressOf } from "../../limits.ts";
import { notify } from "../../notify.ts";
import { refundUnused } from "../../payments.ts";
import { settings } from "../../settings.ts";
import { refuseClaimed } from "../staff.ts";
import { isOn, needOn } from "./features.ts";

/** One running advert for this search, or null. */
export const advertFor = async (db: Db, matching: Parameters<typeof pickAdvert>[1]) =>
  (await isOn(db, "advertising")) ? pickAdvert(db, matching) : null;

/** The registration of the project that is valid now. */
const registrationOf = (trx: Trx, accountId: string) =>
  trx
    .selectFrom("verification")
    .where("accountId", "=", accountId)
    .where("kind", "=", "rera_project")
    .where("result", "=", "passed")
    .where((eb) => eb.or([eb("expiresAt", "is", null), eb("expiresAt", ">", now)]))
    .select("id")
    .orderBy("expiresAt", (order) => order.desc().nullsFirst())
    .limit(1)
    .executeTakeFirst();

export function campaigns(app: FastifyInstance) {
  const { db } = app;

  // Advertising -------------------------------------------------------------

  app.get("/campaigns", async (request) => {
    const person = signedIn(request);
    if (!(await isOn(db, "advertising"))) return { open: false, items: [] };
    const items = await db
      .selectFrom("campaign")
      .where("accountId", "=", person.id)
      .selectAll()
      .select((eb) => [
        sql<number>`(select coalesce(sum(views), 0)::int from campaign_day d where d.campaign_id = ${eb.ref("campaign.id")})`.as(
          "views",
        ),
        sql<number>`(select coalesce(sum(spent_paise), 0)::float8 from campaign_day d where d.campaign_id = ${eb.ref("campaign.id")}
          and d.day = (now() at time zone 'Asia/Kolkata')::date)`.as("spentTodayPaise"),
      ])
      .orderBy("id", "desc")
      .execute();
    return { open: true, items, viewPaise: settings.adverts.viewPaise };
  });

  app.post("/campaigns", async (request, reply) => {
    const body = z
      .object({
        offerId: z.uuid(),
        localities: z.array(z.uuid()).min(1).max(50),
        budgetPaise: z.int().min(100_00),
        /** The most for one day. */
        dailyPaise: z.int().min(10_00).optional(),
        startsAt: z.iso.datetime({ offset: true }),
        endsAt: z.iso.datetime({ offset: true }),
      })
      .refine((value) => value.endsAt > value.startsAt, "The end must be after the start")
      .parse(request.body);
    await needOn(db, "advertising");
    const saved = await change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("offer.id", "=", body.offerId)
        .where("offer.sellerId", "=", person.id)
        .where("offer.status", "=", "live")
        .select(["offer.id", "property.type"])
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      const rera = await registrationOf(trx, person.id);
      if (offer.type === "project" && !rera) throw new AppError("RERA_NEEDED");
      const campaign = await trx
        .insertInto("campaign")
        .values({
          accountId: person.id,
          offerId: offer.id,
          isProject: offer.type === "project",
          reraVerificationId: rera?.id ?? null,
          area: JSON.stringify({ localities: body.localities }),
          budgetPaise: body.budgetPaise,
          dailyPaise: body.dailyPaise ?? null,
          viewPaise: settings.adverts.viewPaise,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
        })
        .returning(["id", "status"])
        .executeTakeFirstOrThrow();
      const payment = await trx
        .insertInto("payment")
        .values({ accountId: person.id, campaignId: campaign.id, amountPaise: body.budgetPaise })
        .returning(["id", "amountPaise", "status"])
        .executeTakeFirstOrThrow();
      return { ...campaign, payment };
    });
    return reply.status(201).send(saved);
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
      // A project runs again only with a registration that is valid now.
      const rera = status === "running" ? await registrationOf(trx, person.id) : undefined;
      if (status === "running" && !rera) {
        const project = await trx
          .selectFrom("campaign")
          .where("id", "=", id)
          .where("isProject", "=", true)
          .select("id")
          .executeTakeFirst();
        if (project) throw new AppError("RERA_NEEDED");
      }
      const row = await trx
        .updateTable("campaign")
        .set({
          status,
          ...(status === "running" && { pausedReason: null, ...(rera && { reraVerificationId: rera.id }) }),
        })
        .where("id", "=", id)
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
