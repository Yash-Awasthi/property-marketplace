import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { type Db, lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { endPlace, movePlace, order, quote, type Wish } from "../../fee-orders.ts";
import { feeTax, keptPlace, priceAt, sponsoredNow, type Tier } from "../../fees.ts";
import { change, idParam, signedIn, staff } from "../../http.ts";
import { company } from "../../payment-company.ts";
import { askRefund } from "../../payments.ts";
import { settings, switches } from "../../settings.ts";
import { refuseClaimed } from "../staff.ts";
import { feeStart } from "./features.ts";

const wish = z
  .strictObject({
    offerId: z.uuid().optional(),
    placeId: z.uuid().optional(),
    sponsored: z.boolean().default(false),
    onlyExtra: z.boolean().optional(),
  })
  .refine((one) => (one.offerId === undefined) !== (one.placeId === undefined), "Name a listing or a place")
  .refine((one) => !one.onlyExtra || one.placeId, "Only a place that is paid can get the extra alone");
const wishes = z
  .array(wish)
  .min(1)
  .max(200)
  .refine((all) => new Set(all.map((one) => one.offerId ?? one.placeId)).size === all.length, "Name each one once");

const tiers = z
  .array(z.strictObject({ from: z.int().min(1).max(10_000), paise: z.int().min(0).max(100_000_00) }))
  .min(1)
  .max(10)
  .refine((all) => all[0]!.from === 1 && all.every((one, at) => at === 0 || one.from > all[at - 1]!.from), {
    message: "Begin with the first place, and count upwards",
    params: { code: "wrong" },
  })
  .refine((all) => all.every((one, at) => at === 0 || one.paise <= all[at - 1]!.paise), {
    message: "More places never cost more each",
    params: { code: "wrong" },
  })
  .refine((all) => all.every((one) => one.paise === 0) || all.every((one) => one.paise >= settings.fees.lowestPaise), {
    message: "A place is free or costs at least the lowest price",
    params: { code: "wrong" },
  });
const price = z.strictObject({
  cityId: z.uuid().nullable().default(null),
  type: z
    .enum(["home", "flat", "building", "commercial_unit", "plot", "farmland", "project", "pg"])
    .nullable()
    .default(null),
  intent: z.enum(["sale", "rent"]).nullable().default(null),
  fromPaise: z.int().min(0).default(0),
  toPaise: z.int().positive().nullable().default(null),
  tiers,
  sponsoredPaise: z.int().min(0),
  reason: z.string().trim().min(5).max(500),
});

/** Those that hold now or will. One that was called off before its first day ends where it begins. */
const pricesNow = (db: Db | Trx) =>
  db
    .selectFrom("feePrice")
    .leftJoin("locality", "locality.id", "feePrice.cityId")
    .where(sql<boolean>`(fee_price.active_to is null or fee_price.active_to > greatest(now(), fee_price.active_from))`)
    .select([
      "feePrice.id",
      sql<boolean>`fee_price.active_from > now()`.as("later"),
      "feePrice.activeFrom",
      "feePrice.activeTo",
      "feePrice.cityId",
      "locality.nameEn as cityEn",
      "locality.nameHi as cityHi",
      "feePrice.type",
      "feePrice.intent",
      "feePrice.fromPaise",
      "feePrice.toPaise",
      sql<Tier[]>`fee_price.tiers`.as("tiers"),
      "feePrice.sponsoredPaise",
    ])
    .orderBy(sql`fee_price.city_id is not null`)
    .orderBy("locality.nameEn")
    .orderBy("feePrice.type")
    .orderBy("feePrice.fromPaise")
    .orderBy("feePrice.activeFrom");

type Cost = { tiers: Tier[]; sponsoredPaise: number };

/** Whether nobody pays more under the first price than under the second, however many listings they have. */
const notDearer = (one: Cost, other: Cost) =>
  one.tiers[0]!.paise === 0 ||
  (one.sponsoredPaise <= other.sponsoredPaise &&
    [...one.tiers, ...other.tiers].every(({ from }) => priceAt(one.tiers, from) <= priceAt(other.tiers, from)));

/** When a change of prices holds. What can cost somebody more waits for the notice that the terms promise. */
async function holdsFrom(trx: Trx, waits: boolean): Promise<Date> {
  const { rows } = await sql<{ at: Date }>`
    select case when ${waits}::boolean and fee_start() is not null then now() + make_interval(days => ${settings.fees.noticeDays})
      else now() end as at`.execute(trx);
  return rows[0]!.at;
}

export function listingFees(app: FastifyInstance) {
  const { db } = app;

  /** Public, so that a seller knows the price before listing. */
  app.get("/listing-prices", async () => {
    const { days, graceDays, refundHours } = settings.fees;
    return {
      start: await feeStart(db),
      days,
      graceDays,
      refundHours,
      taxPercent: feeTax(),
      items: await pricesNow(db).execute(),
    };
  });

  app.get("/me/places", async (request) => {
    const person = signedIn(request);
    const start = await feeStart(db);
    const { rows: places } = await asSystem(() =>
      sql`
      select t.id, t.offer_id, t.days_waiting,
        t.sponsored and (t.days_waiting > 0 or ${sponsoredNow}) as sponsored,
        case when ${sponsoredNow} then t.sponsored_until + coalesce(now() - t.stopped_at, interval '0') end as sponsored_until,
        o.status in ('checking', 'live', 'paused') and not fee_costs(o.property_id, o.intent, o.price_paise, now()) as free,
        (had.tiers -> 0 ->> 'paise')::float8 as worth, t.started_at, t.stopped_at, t.moves, p.typed_address, o.status as offer_status,
        case when t.sponsored then (select coalesce(sum(d.tops), 0)::int from offer_day d where d.offer_id = t.offer_id and d.day > current_date - 30) end as tops,
        t.paid_until + coalesce(now() - t.stopped_at, interval '0') as paid_until,
        paid.lines > 0 and (t.started_at is null or not exists (select 1 from fee_line l join fee_place x on x.id = l.place_id
          where x.account_id = t.account_id and l.refunded_property = o.property_id)) as can_end,
        coalesce(t.paid_until - make_interval(days => paid.days) > coalesce(t.stopped_at, now()), false) as stays
      from fee_place t join fee_price had on had.id = t.price_id left join offer o on o.id = t.offer_id left join property p on p.id = o.property_id
      cross join lateral (
        select count(*) as lines, coalesce(sum(l.days) filter (where not l.only_extra), 0)::int as days
        from fee_line l join fee_order f on f.id = l.order_id join payment y on y.fee_order_id = l.order_id
        where l.place_id = t.id and l.refunded_at is null and f.begun_at is not null and y.status = 'paid' and y.second_of is null
          and l.total_paise >= 100 and (t.started_at is null or y.paid_at > now() - make_interval(hours => ${settings.fees.refundHours}::int))) paid
      where t.account_id = ${person.id} and t.ended_at is null and ${keptPlace}
      order by t.paid_until nulls first, t.id limit 500`.execute(db),
    );
    // Listings that need a place: open, not free, and without one.
    const { rows: waiting } = await asSystem(() =>
      sql`
      select o.id as offer_id, p.typed_address, o.status, o.closed_reason, f.tiers, f.sponsored_paise::float8 as sponsored_paise
      from offer o join property p on p.id = o.property_id cross join lateral fee_price_of(o.property_id, o.intent, o.price_paise) f
      where o.seller_id = ${person.id} and not o.claim and o.staff_hold is null and o.status in ('checking', 'live', 'paused')
        and (f.tiers -> 0 ->> 'paise')::bigint > 0
        and not exists (select 1 from fee_place t where t.offer_id = o.id and t.ended_at is null and ${keptPlace})
      order by o.closed_reason = 'unpaid' desc nulls last, o.id limit 500`.execute(db),
    );
    const { graceDays, moves } = settings.fees;
    return { start, graceDays, moves, places, waiting: start ? waiting : [] };
  });

  const needFee = async () => {
    if (!(await feeStart(db))) throw new AppError("SWITCHED_OFF");
  };

  /** The whole price with tax, before anything is ordered. */
  app.post("/me/places/quote", { config: { who: "active" } }, async (request) => {
    const person = signedIn(request);
    const body = z.strictObject({ wishes }).parse(request.body);
    await needFee();
    return asSystem(() => db.transaction().execute((trx) => quote(trx, person.id, body.wishes as Wish[])));
  });

  app.post("/me/places/orders", { config: { who: "active" } }, async (request, reply) => {
    const body = z.strictObject({ wishes, total: z.int().positive() }).parse(request.body);
    await needFee();
    const saved = await change(request, (trx, person) => order(trx, person.id, body.wishes as Wish[], body.total));
    return reply.status(201).send(saved);
  });

  app.put("/me/places/:id/listing", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { offerId } = z.strictObject({ offerId: z.uuid() }).parse(request.body);
    await change(request, (trx, person) => movePlace(trx, person.id, id, offerId));
    return reply.status(204).send();
  });

  /** Ends a place and gives its money back, where the terms allow it. */
  app.delete("/me/places/:id", { config: { who: "restricted" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const { back, stays } = await endPlace(trx, person.id, id);
      await asSystem(async () => {
        for (const one of back)
          await askRefund(trx, one.paymentId, one.paise, "The seller took the listing back in time");
      });
      return { refundPaise: back.reduce((sum, one) => sum + one.paise, 0), stays };
    });
  });

  // Staff ---------------------------------------------------------------------

  app.get("/staff/listing-prices", async (request) => {
    staff(request, "admin");
    const { noticeDays, lowestPaise } = settings.fees;
    const picks = await db
      .selectFrom("suggestedPick")
      .innerJoin("offer", "offer.id", "suggestedPick.offerId")
      .innerJoin("property", "property.id", "offer.propertyId")
      .where("suggestedPick.endsAt", ">", now)
      .select([
        "suggestedPick.id",
        "suggestedPick.reason",
        "suggestedPick.endsAt",
        "property.id as propertyId",
        "property.typedAddress",
      ])
      .orderBy("suggestedPick.endsAt")
      .execute();
    return {
      start: await feeStart(db),
      canBegin: switches.payments && !!company(),
      noticeDays,
      lowestPaise,
      items: await pricesNow(db).execute(),
      picks,
    };
  });

  /** A new price takes the place of the present one for the same case, at once when nobody pays more for it. */
  app.post("/staff/listing-prices", async (request, reply) => {
    staff(request, "admin");
    const { reason, ...body } = price
      .refine((one) => one.toPaise === null || one.toPaise > one.fromPaise, "The band must end above its start")
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      await lock(trx, "fee-prices");
      const same = (await pricesNow(trx).execute()).filter(
        (one) =>
          one.cityId === body.cityId &&
          one.type === body.type &&
          one.intent === body.intent &&
          one.fromPaise === body.fromPaise,
      );
      const old = same.find((one) => !one.later);
      const free = body.tiers[0]!.paise === 0;
      // A band that ends lower than before leaves some properties to another price.
      const covers = !old || body.toPaise === null || (old.toPaise !== null && body.toPaise >= old.toPaise);
      const cheap = free || (!!old && old.toPaise === body.toPaise && notDearer(body, old));
      const activeFrom = await holdsFrom(trx, !(cheap && covers));
      for (const one of same) {
        await trx
          .updateTable("feePrice")
          .set({ activeTo: one === old ? activeFrom : one.activeFrom })
          .where("id", "=", one.id)
          .execute();
      }
      const row = await trx
        .insertInto("feePrice")
        .values({ ...body, activeFrom, tiers: JSON.stringify(body.tiers), addedBy: person.id })
        .returning(["id", "activeFrom"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "fee-price.add", { type: "fee_price", id: row.id }, reason, { ...body, activeFrom });
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/listing-prices/:id/end", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(request.body);
    return change(request, async (trx, person) => {
      await lock(trx, "fee-prices");
      const all = await pricesNow(trx).execute();
      const row = all.find((one) => one.id === id && one.activeTo === null);
      if (!row) throw new AppError("WRONG_STEP");
      const others = all.filter((one) => one.id !== id);
      // One that has not begun is called off, and the price before it goes on.
      const activeTo = row.later ? row.activeFrom : await holdsFrom(trx, !others.every((one) => notDearer(one, row)));
      await trx.updateTable("feePrice").set({ activeTo }).where("id", "=", id).execute();
      const before = others.find(
        (one) =>
          row.later &&
          one.activeTo?.getTime() === row.activeFrom.getTime() &&
          one.cityId === row.cityId &&
          one.type === row.type &&
          one.intent === row.intent &&
          one.fromPaise === row.fromPaise,
      );
      if (before) await trx.updateTable("feePrice").set({ activeTo: null }).where("id", "=", before.id).execute();
      await audit(trx, person.id, "fee-price.end", { type: "fee_price", id }, reason, { activeTo });
      return { id, activeTo };
    });
  });

  /** The first day, or null to stop asking for money. The terms promise the notice before it. */
  app.put("/staff/listing-fee", async (request) => {
    staff(request, "admin");
    const body = z
      .strictObject({
        startsAt: z.iso.datetime({ offset: true }).nullable(),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(request.body);
    if (body.startsAt) {
      // Without a way to pay every listing would disappear.
      if (!switches.payments || !company()) throw new AppError("SWITCHED_OFF");
      if (Date.parse(body.startsAt) < Date.now() + settings.fees.noticeDays * 86_400_000 - 60_000) {
        throw new AppError("BAD_REQUEST", {
          fields: { startsAt: "Leave the days of notice that the terms promise" },
          problems: { startsAt: { code: "too_early" } },
        });
      }
    }
    return change(request, async (trx, person) => {
      await trx
        .updateTable("productSetting")
        .set({ enabled: body.startsAt !== null, startsAt: body.startsAt, changedBy: person.id, changedAt: now })
        .where("name", "=", "listing_fee")
        .execute();
      await audit(
        trx,
        person.id,
        `listing-fee.${body.startsAt ? "on" : "off"}`,
        { type: "feature", id: null },
        body.reason,
        {
          startsAt: body.startsAt,
        },
      );
      return { startsAt: body.startsAt };
    });
  });

  app.post("/staff/suggested", async (request, reply) => {
    staff(request, "admin");
    const body = z
      .strictObject({ propertyId: z.uuid(), reason: z.string().trim().min(5).max(500) })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .where("propertyId", "=", body.propertyId)
        .where("status", "=", "live")
        .where("sellerId", "!=", person.id)
        .where(({ not, exists, selectFrom }) =>
          not(
            exists(
              selectFrom("suggestedPick").whereRef("offerId", "=", "offer.id").where("endsAt", ">", now).select("id"),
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
          pickedBy: person.id,
          endsAt: sql`now() + make_interval(days => ${settings.fees.pickDays})`,
        })
        .returning(["id", "endsAt"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "suggested.add", { type: "offer", id: offer.id }, body.reason);
      return row;
    });
    return reply.status(201).send(saved);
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

  /** Somebody called this seller about the end of the paid days. */
  app.post("/staff/fee-calls/:id/called", async (request) => {
    staff(request, "support");
    const { id } = idParam.parse(request.params);
    const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(request.body);
    return change(request, async (trx, person) => {
      await refuseClaimed(trx, person, "fee-calls", id);
      const row = await trx
        .updateTable("feePlace")
        .set({ calledAt: now })
        .where("id", "=", id)
        .where("calledAt", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, "fee-call.done", { type: "fee_place", id }, reason);
      return row;
    });
  });
}
