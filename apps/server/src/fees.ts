/** What a public listing costs, and whether it is paid. */
import { bySystem } from "./acting.ts";
import { type Db, type RawBuilder, sql, type Trx } from "./db.ts";
import { env } from "./env.ts";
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

/** Whether this offer may not be public before its place is paid. */
export const feeDue = bySystem(async (db: Db | Trx, offerId: string): Promise<boolean> => {
  const { rows } = await sql<{ due: boolean }>`select fee_due(${offerId}, ${settings.fees.graceDays}) as due`.execute(
    db,
  );
  return rows[0]!.due;
});

/** After a sale the place of the sold listing takes the next one, without a payment and without a step of the seller. */
export const takeFreePlace = bySystem(async (trx: Trx, offerId: string): Promise<boolean> => {
  const { rows } = await sql`
    update fee_place t set offer_id = ${offerId} where t.id = (
      select f.id from fee_place f join offer o on o.id = ${offerId} join fee_price had on had.id = f.price_id
      cross join lateral fee_price_of(o.property_id, o.intent, o.price_paise) asked
      left join offer before on before.id = f.offer_id
      where f.account_id = o.seller_id and f.ended_at is null and (f.days_waiting > 0 or f.paid_until > now())
        and f.organisation_id is not distinct from o.organisation_id
        and (f.offer_id is null or before.status in ('closed', 'expired', 'removed'))
        and (had.tiers -> 0 ->> 'paise')::bigint >= (asked.tiers -> 0 ->> 'paise')::bigint
        and not exists (select 1 from fee_place x where x.offer_id = o.id and x.ended_at is null and (x.days_waiting > 0 or x.paid_until > now()))
      order by f.paid_until desc nulls last limit 1 for update of f)
    returning t.id`.execute(trx);
  return rows.length > 0;
});

/** The offer keeps no place that was never paid, so that the free one can take it. */
export const dropUnpaidPlace = bySystem((trx: Trx, offerId: string) =>
  sql`update fee_place set offer_id = null, ended_at = now()
    where offer_id = ${offerId} and ended_at is null and days_waiting = 0 and coalesce(paid_until, '-infinity') <= now()
      and exists (select 1 from fee_place f join offer o on o.id = ${offerId} left join offer before on before.id = f.offer_id
        where f.account_id = o.seller_id and f.ended_at is null and (f.days_waiting > 0 or f.paid_until > now())
          and (f.offer_id is null or before.status in ('closed', 'expired', 'removed')))`.execute(trx),
);

export interface Top {
  offerId: string;
  propertyId: string;
  label: "sponsored" | "suggested";
  pricePaise: number;
  seller: string;
  sellerRole: string;
}

/** The places above the results: first those that paid, taking turns, then those an administrator picked. */
export const topOffers = bySystem(
  async (db: Db, matching: { from: RawBuilder<unknown>; where: RawBuilder<unknown> }): Promise<Top[]> => {
    const { from, where } = matching;
    const { rows } = await sql<Top>`
      with wanted as (
        select offer_id, 'sponsored' as label from fee_place
          where sponsored and ended_at is null and stopped_at is null and paid_until > now() and offer_id is not null and fee_start() <= now()
        union all select offer_id, 'suggested' from suggested_pick where ends_at > now()
      ), found as (
        select distinct on (p.id) o.id as offer_id, p.id as property_id, w.label, o.price_paise,
          coalesce(office_name(o.organisation_id), a.display_name) as seller, o.seller_role
        from ${from} join wanted w on w.offer_id = o.id join account a on a.id = o.seller_id
        where ${where} and p.status = 'open'
          and not exists (select 1 from fraud_signal f where f.offer_id = o.id and f.decided_at is null)
        order by p.id, w.label, random()
      )
      select * from found order by label, random() limit ${settings.fees.top}`.execute(db);
    return rows;
  },
);

/** Offers that would share the places above the results with this one: same city, kind and intent. */
export const sponsoredBeside = bySystem(async (db: Db | Trx, offerId: string): Promise<number> => {
  const { rows } = await sql<{ others: number }>`
    select count(*)::int as others from offer me
      join property mine on mine.id = me.property_id join locality at on at.id = mine.locality_id
      join fee_place t on t.sponsored and t.ended_at is null and (t.days_waiting > 0 or t.paid_until > now())
      join offer o on o.id = t.offer_id and o.id <> me.id and o.intent = me.intent
      join property p on p.id = o.property_id and p.type = mine.type
      join locality l on l.id = p.locality_id and coalesce(l.parent_id, l.id) = coalesce(at.parent_id, at.id)
    where me.id = ${offerId}`.execute(db);
  return rows[0]!.others;
});
