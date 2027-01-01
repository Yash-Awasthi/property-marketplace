import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { type Db, lock, now, type RawBuilder, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { sponsoredNow } from "../../fees.ts";
import { change, idParam, staff } from "../../http.ts";
import { settings } from "../../settings.ts";

const days = z.int().min(1).max(365);
const reason = z.string().trim().min(5).max(500);

interface Listed {
  id: string;
  sponsored: boolean;
  /** Null for a place that the seller paid for here. */
  reason: string | null;
  endsAt: Date;
  propertyId: string;
  typedAddress: string;
  intent: string;
  seller: string;
  /** How often it stood above the results in 30 days. */
  tops: number;
  /** Why it stands nowhere at present. */
  away: "listing" | "property" | "question" | null;
}

/** `places` gives id, offer_id, sponsored, reason, ends_at and position. */
const listed = bySystem(async (db: Db, places: RawBuilder<unknown>): Promise<Listed[]> => {
  const { rows } = await sql<Listed>`
    select x.id, x.sponsored, x.reason, x.ends_at, p.id as property_id, p.typed_address, o.intent,
      coalesce(office_name(o.organisation_id), a.display_name) as seller,
      (select coalesce(sum(d.tops), 0)::int from offer_day d where d.offer_id = o.id and d.day > current_date - 30) as tops,
      case when o.status <> 'live' then 'listing' when p.status <> 'open' then 'property'
        when exists (select 1 from fraud_signal f where f.offer_id = o.id and f.decided_at is null) then 'question' end as away
    from (${places}) x join offer o on o.id = x.offer_id join property p on p.id = o.property_id
      join account a on a.id = o.seller_id
    order by x.sponsored desc, x.position, x.id`.execute(db);
  return rows;
});

/** The places above the results, as an administrator arranges them. Those that sellers paid for here are only shown. */
export function top(app: FastifyInstance) {
  const { db } = app;

  app.get("/staff/top", async (request) => {
    staff(request, "admin");
    const [picks, paid] = await Promise.all([
      listed(
        db,
        sql`select id, offer_id, sponsored, reason, ends_at, position from suggested_pick where ends_at > now()`,
      ),
      listed(
        db,
        sql`select t.id, t.offer_id, true as sponsored, null::text as reason, coalesce(t.sponsored_until, t.paid_until) as ends_at,
            0 as position from fee_place t
          where t.sponsored and t.ended_at is null and t.offer_id is not null and ${sponsoredNow} and fee_start() <= now()`,
      ),
    ]);
    return { most: settings.fees.top, days: settings.fees.pickDays, picks, paid };
  });

  app.post("/staff/suggested", async (request, reply) => {
    staff(request, "admin");
    const body = z
      .strictObject({
        propertyId: z.uuid(),
        reason,
        sponsored: z.boolean().default(false),
        days: days.default(settings.fees.pickDays),
      })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      await lock(trx, "suggested");
      const offer = await trx
        .selectFrom("offer")
        .where("propertyId", "=", body.propertyId)
        .where("status", "=", "live")
        .where("sellerId", "!=", person.id)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom("suggestedPick")
                .whereRef("offerId", "=", "offer.id")
                .where("endsAt", ">", now)
                .select("id"),
            ),
          ),
        )
        .select("id")
        .orderBy(sql`seller_role <> 'owner'`)
        .orderBy("publishedAt")
        .limit(1)
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      const row = await trx
        .insertInto("suggestedPick")
        .values({
          offerId: offer.id,
          reason: body.reason,
          sponsored: body.sponsored,
          position: sql`(select coalesce(max(position), 0) + 1 from suggested_pick where ends_at > now())`,
          pickedBy: person.id,
          endsAt: sql`now() + make_interval(days => ${body.days})`,
        })
        .returning(["id", "endsAt"])
        .executeTakeFirstOrThrow();
      const { sponsored, days } = body;
      await audit(trx, person.id, "suggested.add", { type: "offer", id: offer.id }, body.reason, { sponsored, days });
      return row;
    });
    return reply.status(201).send(saved);
  });

  /** The first of these stands first. */
  app.put("/staff/suggested/order", async (request, reply) => {
    staff(request, "admin");
    const { ids } = z.strictObject({ ids: z.array(z.uuid()).min(1).max(500) }).parse(request.body);
    await change(request, async (trx, person) => {
      await lock(trx, "suggested");
      await sql`update suggested_pick s set position = t.at from unnest(${ids}::uuid[]) with ordinality t(id, at)
        where s.id = t.id and s.ends_at > now()`.execute(trx);
      await audit(trx, person.id, "suggested.order", { type: "offer", id: null }, null, { ids });
    });
    return reply.status(204).send();
  });

  /** Another label, or so many days from now. */
  app.patch("/staff/suggested/:id", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({ sponsored: z.boolean().optional(), days: days.optional(), reason })
      .refine((one) => one.sponsored !== undefined || one.days !== undefined, "Send what to change")
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("suggestedPick")
        .set({
          reason: body.reason,
          ...(body.sponsored !== undefined && { sponsored: body.sponsored }),
          ...(body.days !== undefined && { endsAt: sql<Date>`now() + make_interval(days => ${body.days})` }),
        })
        .where("id", "=", id)
        .where("endsAt", ">", now)
        .returning(["id", "offerId", "sponsored", "endsAt"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      const { offerId, ...changed } = row;
      const { sponsored, endsAt } = changed;
      await audit(trx, person.id, "suggested.change", { type: "offer", id: offerId }, body.reason, {
        sponsored,
        endsAt,
      });
      return changed;
    });
  });

  app.delete("/staff/suggested/:id", async (request, reply) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      const row = await trx
        .updateTable("suggestedPick")
        .set({ endsAt: now })
        .where("id", "=", id)
        .where("endsAt", ">", now)
        .returning("offerId")
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, "suggested.end", { type: "offer", id: row.offerId }, null);
    });
    return reply.status(204).send();
  });
}
