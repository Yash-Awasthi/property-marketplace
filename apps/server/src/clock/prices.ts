import { type Db, sql } from "../db.ts";

/** Middle asking price for each place and kind this month. A property counts once, whoever sells it. The website hides months with few records. */
export async function measurePrices(db: Db): Promise<void> {
  await sql`
    insert into locality_price (locality_id, month, type, intent, record_count, median_paise_per_sqft)
    select r.locality_id, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, r.type, r.intent, count(*),
      greatest(1, round(percentile_cont(0.5) within group (order by r.rate)))::bigint
    from (
      select p.locality_id, p.type, o.intent, avg(o.price_paise / p.area_sqft) as rate
      from offer o join property p on p.id = o.property_id
      where o.status = 'live' and p.type <> 'project'
      group by p.id, o.intent
    ) r
    group by r.locality_id, r.type, r.intent
    on conflict (locality_id, month, type, intent) do update
      set record_count = excluded.record_count, median_paise_per_sqft = excluded.median_paise_per_sqft`.execute(db);
}
