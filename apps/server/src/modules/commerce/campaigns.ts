import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem, bySystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { type Db, now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { refundUnused } from "../../payments.ts";
import { refuseClaimed } from "../staff.ts";
import { isOn, needOn } from "./features.ts";

/** Cost of showing one advert once. */
const VIEW_PAISE = 10;

/** One running advert for this search, or null. It is charged only when it is shown. */
export const pickAdvert = bySystem(chooseAdvert);
async function chooseAdvert(db: Db, intent: string, localities: string[] | undefined) {
  if (!(await isOn(db, "advertising"))) return null;
  const { rows } = await sql<{ campaignId: string; propertyId: string; pricePaise: number; typedAddress: string }>`
    with chosen as (
      select c.id from campaign c join offer o on o.id = c.offer_id
      where c.status = 'running' and o.status = 'live' and o.intent = ${intent}::offer_intent
        and now() between c.starts_at and c.ends_at and c.spent_paise + ${VIEW_PAISE} <= c.budget_paise
        and (${localities ?? null}::text[] is null or c.area -> 'localities' ?| ${localities ?? null}::text[])
      order by random() limit 1 for update of c skip locked
    )
    update campaign c set spent_paise = spent_paise + ${VIEW_PAISE}
    from chosen, offer o, property p
    where c.id = chosen.id and o.id = c.offer_id and p.id = o.property_id
    returning c.id as campaign_id, p.id as property_id, o.price_paise, p.typed_address`.execute(db);
  return rows[0] ? { ...rows[0], label: "advert" } : null;
}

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
      .orderBy("id", "desc")
      .execute();
    return { open: true, items };
  });

  app.post("/campaigns", async (request, reply) => {
    const body = z
      .object({
        offerId: z.uuid(),
        localities: z.array(z.uuid()).min(1).max(50),
        budgetPaise: z.int().min(100_00),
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
      const rera = await trx
        .selectFrom("verification")
        .where("accountId", "=", person.id)
        .where("kind", "=", "rera_project")
        .where("result", "=", "passed")
        .where((eb) => eb.or([eb("expiresAt", "is", null), eb("expiresAt", ">", now)]))
        .select("id")
        .limit(1)
        .executeTakeFirst();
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
      const row = await trx
        .updateTable("campaign")
        .set({ status })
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
