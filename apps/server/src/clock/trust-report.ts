import { type Db, sql } from "../db.ts";

const METHOD =
  "Counted from the live database on the first day of the next month. Times are medians in hours. Nothing is left out, including poor results.";

export async function publishTrustReport(db: Db): Promise<void> {
  await sql`
    with period as (
      select date_trunc('month', now() at time zone 'Asia/Kolkata') - interval '1 month' as local_start
    ), span as (
      select local_start::date as month, local_start at time zone 'Asia/Kolkata' as from_time,
        (local_start + interval '1 month') at time zone 'Asia/Kolkata' as to_time from period
    )
    insert into trust_report (month, figures, method, published_at)
    select month, jsonb_build_object(
      'offersPublished', (select count(*) from offer where published_at >= from_time and published_at < to_time),
      'offersRemoved', (select count(*) from audit_event where action = 'offer.remove' and recorded_at >= from_time and recorded_at < to_time),
      'checksFailed', (select count(*) from audit_event where action in ('verification.failed', 'authority.failed') and recorded_at >= from_time and recorded_at < to_time),
      'duplicatesMerged', (select count(*) from property_merge where created_at >= from_time and created_at < to_time),
      'reports', (select count(*) from complaint where created_at >= from_time and created_at < to_time),
      'reportsUpheld', (select count(*) from complaint where resolved_at >= from_time and resolved_at < to_time and outcome = 'upheld'),
      'reportsLate', (select count(*) from complaint where created_at >= from_time and created_at < to_time and coalesce(resolved_at, now()) > resolve_by),
      'medianHoursToDecide', (select round((percentile_cont(0.5) within group (order by extract(epoch from resolved_at - created_at) / 3600))::numeric, 1)
        from complaint where resolved_at >= from_time and resolved_at < to_time)
    ), ${METHOD}, now()
    from span
    on conflict (month) do nothing`.execute(db);
}
