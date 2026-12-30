import { type Db, slowly, sql, type Trx } from "../db.ts";

/**
 * Middle asking price for each place and kind in a month. A property counts once, whoever sells it, and a disputed
 * one not at all. The website hides months with few records.
 *
 * This month is measured every time. Months that ended while the worker was away, and earlier months with a property
 * that has been disputed, are worked out again from the history of offers.
 *
 * A month cannot hold zero, so an emptied group is marked with one paisa and its row then goes.
 */
export const measurePrices = (db: Db): Promise<void> => slowly(db, measure, 120);

async function measure(trx: Trx): Promise<void> {
  await sql`
    with run as (
      select date_trunc('month', now() at time zone 'Asia/Kolkata') as this_month,
        date_trunc('month', coalesce((select ran_at from system_run where name = 'prices'), now()) at time zone 'Asia/Kolkata') as since
    ), months as (
      select distinct d.month, d.month >= run.since as missed, d.month = run.this_month as running,
        (d.month + interval '1 month') at time zone 'Asia/Kolkata' as until
      from run cross join lateral (
        select month::timestamp as month from locality_price
        union all select generate_series(run.since, run.this_month, interval '1 month')
      ) d
    ), disputed as (
      select id, locality_id, type from property where status = 'frozen'
      union select p.id, p.locality_id, p.type from property p join property_change c on c.property_id = p.id
        where c.before ->> 'status' = 'frozen'
    ), held as (
      select m.month, m.missed, p.locality_id, p.type, o.intent, p.status = 'open' as open,
        d.id is not null as disputed, avg(was.price / p.area_sqft) as rate
      from months m cross join offer o
      join property p on p.id = o.property_id and p.type not in ('project', 'pg')
      left join disputed d on d.id = p.id
      cross join lateral (
        select
          case when m.running then o.status else (select e.to_status from offer_event e
            where e.offer_id = o.id and e.recorded_at < m.until order by e.recorded_at desc, e.id desc limit 1) end as status,
          case when m.running then o.price_paise else (select h.price_paise from price_history h
            where h.offer_id = o.id and h.recorded_at < m.until order by h.recorded_at desc, h.id desc limit 1) end as price
      ) was
      where was.status = 'live' and (m.missed or (p.locality_id, p.type) in (select locality_id, type from disputed))
      group by m.month, m.missed, p.id, d.id, o.intent
    ), counted as (
      select month::date as month, missed, locality_id, type, intent, bool_or(disputed) as disputed,
        count(*) filter (where open)::int as records,
        percentile_cont(0.5) within group (order by rate) filter (where open) as middle
      from held group by month, missed, locality_id, type, intent
    )
    insert into locality_price (locality_id, month, type, intent, record_count, median_paise_per_sqft)
    select c.locality_id, c.month, c.type, c.intent, greatest(c.records, 1), greatest(1, round(coalesce(c.middle, 1)))::bigint
    from counted c
    where (c.missed and c.records > 0) or ((c.missed or c.disputed) and exists (select 1 from locality_price l
      where l.locality_id = c.locality_id and l.month = c.month and l.type = c.type and l.intent = c.intent))
    on conflict (locality_id, month, type, intent) do update
      set record_count = excluded.record_count, median_paise_per_sqft = excluded.median_paise_per_sqft`.execute(trx);
  await trx.deleteFrom("localityPrice").where("recordCount", "=", 1).where("medianPaisePerSqft", "=", 1).execute();
}
