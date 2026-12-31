/** What a public listing costs, and whether it is paid. */
import { bySystem } from "./acting.ts";
import { type Db, type RawBuilder, sql, type Trx } from "./db.ts";
import { env } from "./env.ts";
import { AppError } from "./errors.ts";
import { settings } from "./settings.ts";

export interface Tier {
  from: number;
  paise: number;
}

/** The price of the n-th place of a seller for one period, before tax. */
export const priceAt = (tiers: Tier[], n: number) => tiers.findLast((tier) => tier.from <= n)?.paise ?? 0;

/** Tax is asked for only once the business has its number. */
export const feeTax = () => (env.TAX_NUMBER ? settings.fees.taxPercent : 0);

export const shareOf = (paise: number, days: number) => Math.round((paise * days) / settings.fees.days);

/** The row `t` of a place still counts. One that ended so long ago is bought like a new one. */
export const keptPlace = sql<boolean>`(t.days_waiting > 0 or coalesce(t.stopped_at, now()) < t.paid_until + interval '60 days')`;
export const hasDays = sql<boolean>`(t.days_waiting > 0 or coalesce(t.stopped_at, now()) < t.paid_until)`;
/** A place can be sponsored for only the first part of its days. */
export const sponsoredUntil = sql<Date | null>`(case when t.sponsored then coalesce(t.sponsored_until, t.paid_until) end)`;
export const sponsoredNow = sql<boolean>`(coalesce(${sponsoredUntil} > coalesce(t.stopped_at, now()), false))`;
/** A place serves only listings that cost no more than the one it was paid for. */
const fits = sql<boolean>`((had.tiers -> 0 ->> 'paise')::bigint >= (asked.tiers -> 0 ->> 'paise')::bigint
  and (not (t.sponsored and (t.days_waiting > 0 or ${sponsoredNow})) or had.sponsored_paise >= asked.sponsored_paise))`;
const over = sql<boolean>`(t.offer_id is null or before.status in ('closed', 'expired', 'removed'))`;

/** Whether this offer may not be public before its place is paid. */
export const feeDue = bySystem(async (db: Db | Trx, offerId: string): Promise<boolean> => {
  const { rows } = await sql<{ due: boolean }>`select fee_due(${offerId}, ${settings.fees.graceDays}) as due`.execute(
    db,
  );
  return rows[0]!.due;
});

/** Waiting days begin when the listing is public already. Days stand still when it is hidden for a check, or frozen. */
export const runDays = bySystem(async (trx: Trx, offerId: string) => {
  await sql`
    update fee_place t set days_waiting = 0, started_at = now(), paid_until = greatest(now(), fee_start()) + make_interval(days => t.days_waiting)
    from offer o where o.id = ${offerId} and t.offer_id = o.id and o.status = 'live' and t.ended_at is null and t.started_at is null
      and t.days_waiting > 0`.execute(trx);
  await sql`
    update fee_place t set stopped_at = now() from offer o join property p on p.id = o.property_id
    where o.id = ${offerId} and t.offer_id = o.id and t.ended_at is null and t.stopped_at is null and t.paid_until > now()
      and (o.status = 'checking' or (o.status = 'live' and p.status = 'frozen'))`.execute(trx);
});

async function givePlace(trx: Trx, placeId: string, offerId: string, counted: boolean) {
  await sql`update fee_place set ended_at = now(), offer_id = null
    where offer_id = ${offerId} and ended_at is null and id <> ${placeId}`.execute(trx);
  await sql`update fee_place set offer_id = ${offerId}, moves = moves + ${counted ? 1 : 0}::int, stopped_at = null,
      paid_until = paid_until + coalesce(now() - stopped_at, interval '0'),
      sponsored_until = sponsored_until + coalesce(now() - stopped_at, interval '0')
    where id = ${placeId}`.execute(trx);
  await runDays(trx, offerId);
}

/** After a sale the place of the sold listing takes the next one, without a payment and without a step of the seller. */
export const takeFreePlace = bySystem(async (trx: Trx, offerId: string): Promise<boolean> => {
  const { rows } = await sql<{ id: string }>`
    select t.id from fee_place t join offer o on o.id = ${offerId} join fee_price had on had.id = t.price_id
      cross join lateral fee_price_of(o.property_id, o.intent, o.price_paise) asked
      left join offer before on before.id = t.offer_id
    where t.account_id = o.seller_id and t.ended_at is null and ${hasDays} and t.organisation_id is not distinct from o.organisation_id
      and ${over} and ${fits}
      and not exists (select 1 from fee_place x where x.offer_id = o.id and x.ended_at is null
        and (x.days_waiting > 0 or coalesce(x.stopped_at, now()) < x.paid_until))
    order by t.paid_until desc nulls last limit 1 for update of t`.execute(trx);
  if (!rows[0]) return false;
  await givePlace(trx, rows[0].id, offerId, false);
  return true;
});

/** By the choice of the seller: free after a sale, else so many times in a period. Answers with the listing that lost it. */
export const giveByHand = bySystem(async (trx: Trx, accountId: string, placeId: string, offerId: string) => {
  const { rows } = await sql<{ before: string | null; free: boolean; moves: number; taken: boolean }>`
    select t.offer_id as before, t.moves, ${over} as free,
      exists (select 1 from fee_place x where x.offer_id = o.id and x.ended_at is null
        and (x.days_waiting > 0 or coalesce(x.stopped_at, now()) < x.paid_until)) as taken
    from fee_place t join fee_price had on had.id = t.price_id left join offer before on before.id = t.offer_id
      join offer o on o.id = ${offerId} and o.seller_id = t.account_id and not o.claim and o.status in ('checking', 'live', 'paused')
      cross join lateral fee_price_of(o.property_id, o.intent, o.price_paise) asked
    where t.id = ${placeId} and t.account_id = ${accountId} and t.ended_at is null and ${hasDays} and ${fits} for update of t`.execute(
    trx,
  );
  const place = rows[0];
  if (!place) throw new AppError("NOT_FOUND");
  if (place.taken) throw new AppError("WRONG_STEP");
  if (!place.free && place.moves >= settings.fees.moves) throw new AppError("ONLY_ONCE");
  await givePlace(trx, placeId, offerId, !place.free);
  return place.before;
});

export interface Top {
  offerId: string;
  propertyId: string;
  label: "sponsored" | "suggested";
  pricePaise: number;
  seller: string;
  sellerRole: string;
}

/**
 * The places above the results: first the sponsored ones, taking turns, then the suggested ones in the order of the
 * administrator. Each kind has places of its own, so neither pushes the other out.
 */
export const topOffers = bySystem(
  async (db: Db, matching: { from: RawBuilder<unknown>; where: RawBuilder<unknown> }): Promise<Top[]> => {
    const { from, where } = matching;
    const { rows } = await sql<Top>`
      with wanted as (
        select t.offer_id, 'sponsored' as label, 0 as position from fee_place t
          where t.sponsored and t.ended_at is null and t.stopped_at is null and t.paid_until > now() and ${sponsoredNow}
            and t.offer_id is not null and fee_start() <= now()
        union all select offer_id, case when sponsored then 'sponsored' else 'suggested' end,
          case when sponsored then 0 else position end from suggested_pick where ends_at > now()
      ), found as (
        select distinct on (p.id) o.id as offer_id, p.id as property_id, w.label, w.position, o.price_paise,
          coalesce(office_name(o.organisation_id), a.display_name) as seller, o.seller_role
        from ${from} join wanted w on w.offer_id = o.id join account a on a.id = o.seller_id
        where ${where} and p.status = 'open'
          and not exists (select 1 from fraud_signal f where f.offer_id = o.id and f.decided_at is null)
        order by p.id, w.label, w.position, random()
      ), placed as (
        select *, row_number() over (partition by label order by position, random()) as at from found
      )
      select offer_id, property_id, label, price_paise, seller, seller_role from placed
      where at <= ${settings.fees.top} order by label, at`.execute(db);
    return rows;
  },
);

/** Offers that would share the places above the results with this one: same city, kind and intent. */
export const sponsoredBeside = bySystem(async (db: Db | Trx, offerId: string): Promise<number> => {
  const { rows } = await sql<{ others: number }>`
    select count(*)::int as others from offer me
      join property mine on mine.id = me.property_id join locality at on at.id = mine.locality_id
      join fee_place t on t.sponsored and t.ended_at is null and (t.days_waiting > 0 or ${sponsoredNow})
      join offer o on o.id = t.offer_id and o.id <> me.id and o.intent = me.intent
      join property p on p.id = o.property_id and p.type = mine.type
      join locality l on l.id = p.locality_id and coalesce(l.parent_id, l.id) = coalesce(at.parent_id, at.id)
    where me.id = ${offerId}`.execute(db);
  return rows[0]!.others;
});
