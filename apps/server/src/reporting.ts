/**
 * Monthly figures for decisions. Only counts are kept, apart from the rows they come from. Each figure stands
 * for ten people or more on both sides, so none tells what one person did.
 */
import { type Db, slowly, sql } from "./db.ts";

export const LEAST = 10;
/** Days after a month before it is counted, so that late answers are in it. */
const WAIT = 3;
export const MONTHS = 12;

export interface Figure {
  figure: string;
  by: "all" | "city" | "type";
  name: string;
  value: number;
  people: number;
}

/**
 * Leaves out what stands for too few people. When something of a list is left out, the smallest one shown
 * goes too: otherwise the total less the rest would tell it.
 */
export function safe(all: Figure[]): Figure[] {
  const lists = Map.groupBy(all, ({ figure, by }) => `${figure}|${by}`);
  return [...lists.values()].flatMap((list) => {
    const shown = list.filter((one) => one.people >= LEAST).sort((a, b) => a.people - b.people);
    return shown.length < list.length ? shown.slice(1) : shown;
  });
}

/** One row for each thing that happened: what, where, how much, and who was on each side. */
const count = (month: string) => sql<Figure>`
  with span as (
    select ${month}::date::timestamp at time zone 'Asia/Kolkata' as from_time,
      (${month}::date + interval '1 month') at time zone 'Asia/Kolkata' as to_time
  ), listed as (
    select o.id, o.seller_id, o.created_at, o.published_at, p.type::text as type, l.district || ', ' || l.state_code as city
    from offer o join property p on p.id = o.property_id join locality l on l.id = p.locality_id
  ), asked as (
    select c.id, c.buyer_id, c.created_at, listed.seller_id, listed.city, listed.type,
      (select min(m.sent_at) from message m where m.conversation_id = c.id and m.sender_id <> c.buyer_id and m.kind <> 'system') as answered,
      (select min(v.created_at) from visit v where v.conversation_id = c.id) as visit
    from conversation c join listed on listed.id = c.offer_id, span
    where c.created_at >= from_time and c.created_at < to_time
  ), facts (figure, kind, city, type, amount, one, other) as (
    select 'offers', 'count', city, type, null::numeric, seller_id, seller_id from listed, span
      where published_at >= from_time and published_at < to_time
    union all
    select 'hours_to_publish', 'middle', city, type, extract(epoch from published_at - created_at) / 3600, seller_id, seller_id
      from listed, span where published_at >= from_time and published_at < to_time
    union all
    select 'contacts', 'count', city, type, null, buyer_id, seller_id from asked
    union all
    select 'hours_to_answer', 'middle', city, type, extract(epoch from answered - created_at) / 3600, buyer_id, seller_id
      from asked where answered is not null
    union all
    select 'answered_in_a_day', 'share', city, type, (coalesce(answered - created_at <= interval '1 day', false))::int, buyer_id, seller_id
      from asked
    union all
    select 'answers_to_visits', 'share', city, type, (visit is not null)::int, buyer_id, seller_id
      from asked where answered is not null
    union all
    select 'reports', 'count', city, type, null, c.raised_by, seller_id
      from complaint c join listed on c.subject_type = 'offer' and c.subject_id = listed.id, span
      where c.created_at >= from_time and c.created_at < to_time
    union all
    select 'refunds', 'count', null, null, null, p.account_id, p.account_id
      from refund r join payment p on p.id = r.payment_id, span
      where r.created_at >= from_time and r.created_at < to_time
    union all
    select 'refunded_rupees', 'sum', null, null, r.amount_paise / 100.0, p.account_id, p.account_id
      from refund r join payment p on p.id = r.payment_id, span
      where r.created_at >= from_time and r.created_at < to_time
    union all
    select case when checked_by is null then 'checks_by_supplier' else 'checks_by_people' end, 'count', null, null, null, account_id, account_id
      from verification, span where checked_at >= from_time and checked_at < to_time and result in ('passed', 'failed')
    union all
    select 'hours_to_check', 'middle', null, null, extract(epoch from checked_at - created_at) / 3600, account_id, account_id
      from verification, span where checked_at >= from_time and checked_at < to_time and result in ('passed', 'failed')
  )
  select figure,
    case when grouping(city) = 0 then 'city' when grouping(type) = 0 then 'type' else 'all' end as by,
    coalesce(city, type, '') as name,
    (case kind when 'count' then count(*) when 'share' then round(100 * avg(amount)) when 'sum' then round(sum(amount))
      else round(percentile_cont(0.5) within group (order by amount)::numeric, 1) end)::float8 as value,
    least(count(distinct one), count(distinct other))::int as people
  from facts
  group by grouping sets ((figure, kind), (figure, kind, city), (figure, kind, type))
  having grouping(city, type) = 3 or coalesce(city, type) is not null`;

/** Counts each month once, when it is over. A month that is counted is never changed. */
export async function countMonths(db: Db): Promise<void> {
  const { rows: months } = await sql<{ month: string }>`
    select to_char(m, 'YYYY-MM-DD') as month
    from generate_series(
      date_trunc('month', now() at time zone 'Asia/Kolkata' - make_interval(days => ${WAIT}::int)) - make_interval(months => ${MONTHS}::int),
      date_trunc('month', now() at time zone 'Asia/Kolkata' - make_interval(days => ${WAIT}::int)) - interval '1 month', interval '1 month') m
    where not exists (select 1 from report_figure where month = m::date)`.execute(db);
  for (const { month } of months) {
    await slowly(
      db,
      async (trx) => {
        const figures = safe((await count(month).execute(trx)).rows);
        if (!figures.length) return;
        await trx
          .insertInto("reportFigure")
          .values(
            figures.map(({ figure, by, name, value, people }) => ({
              month,
              figure,
              value,
              people,
              ...(by !== "all" && { [by]: name }),
            })),
          )
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      },
      300,
    );
  }
}
