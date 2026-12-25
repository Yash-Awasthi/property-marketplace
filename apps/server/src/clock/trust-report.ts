import { type Db, sql } from "../db.ts";

const METHOD =
  "Counted from the live database on the first day of the next month. Times are medians in hours. Nothing is left out, including poor results. The fake listing rate is the reports of fake listings we agreed with for every 100 offers public in the month.";

/**
 * Publishes every month that has ended and keeps the running one up to date, unpublished.
 * A published month is never changed.
 */
export async function publishTrustReport(db: Db): Promise<void> {
  await sql`
    with run as (
      select date_trunc('month', now() at time zone 'Asia/Kolkata') as this_month
    ), months as (
      select this_month - interval '1 month' as local_start from run
      union select this_month from run
      union select month::timestamp from trust_report where published_at is null
    ), span as (
      select local_start::date as month, local_start at time zone 'Asia/Kolkata' as from_time,
        (local_start + interval '1 month') at time zone 'Asia/Kolkata' as to_time, local_start < this_month as ended
      from months, run
    ), reports as (
      -- A decision taken to appeal is opened as a report with its appeal, in one transaction. It is not one.
      select * from complaint c where not exists
        (select 1 from complaint_appeal a where a.complaint_id = c.id and a.created_at = c.created_at)
    )
    insert into trust_report (month, figures, method, published_at)
    select month, jsonb_build_object(
      'offersPublished', (select count(*) from offer where published_at >= from_time and published_at < to_time),
      'offersRemoved', (select count(*) from audit_event where action = 'offer.remove' and not details ? 'approvedBy' and recorded_at >= from_time and recorded_at < to_time),
      -- A ban removes the offers in the transaction that records the approval, so their times are equal.
      'offersRemovedByBan', (select count(*) from audit_event b
        join offer o on o.seller_id = b.subject_id
        join offer_event e on e.offer_id = o.id and e.to_status = 'removed' and e.recorded_at = b.recorded_at
        where b.action = 'approval.approved' and b.details ->> 'action' = 'account.suspend'
          and b.recorded_at >= from_time and b.recorded_at < to_time),
      'accountsBanned', (select count(*) from audit_event where action = 'approval.approved' and details ->> 'action' = 'account.suspend'
        and recorded_at >= from_time and recorded_at < to_time),
      'checksFailed', (select count(*) from audit_event where action in ('verification.failed', 'authority.failed') and recorded_at >= from_time and recorded_at < to_time),
      'duplicatesMerged', (select count(*) from property_merge where created_at >= from_time and created_at < to_time),
      'reports', (select count(*) from reports where created_at >= from_time and created_at < to_time),
      'reportsUpheld', (select count(*) from reports where resolved_at >= from_time and resolved_at < to_time and outcome = 'upheld'),
      'reportsLate', (select count(*) from reports where created_at >= from_time and created_at < to_time and coalesce(resolved_at, now()) > resolve_by),
      'appeals', (select count(*) from complaint_appeal where created_at >= from_time and created_at < to_time),
      'appealsChanged', (select count(*) from complaint_appeal where decided_at >= from_time and decided_at < to_time and outcome = 'changed'),
      'fakeListingRate', (select round(100.0 *
          (select count(*) from reports where category = 'fake_listing' and outcome = 'upheld' and resolved_at >= from_time and resolved_at < to_time)
          / nullif(count(*), 0), 2)
        from offer o where o.published_at < to_time and (o.status = 'live' or exists
          (select 1 from offer_event e where e.offer_id = o.id and e.from_status = 'live' and e.recorded_at >= from_time))),
      'medianHoursToFirstAnswer', (select round((percentile_cont(0.5) within group (order by extract(epoch from acknowledged_at - created_at) / 3600))::numeric, 1)
        from reports where acknowledged_at >= from_time and acknowledged_at < to_time),
      'medianHoursToDecide', (select round((percentile_cont(0.5) within group (order by extract(epoch from resolved_at - created_at) / 3600))::numeric, 1)
        from reports where resolved_at >= from_time and resolved_at < to_time),
      'medianHoursToRefund', (select round((percentile_cont(0.5) within group (order by extract(epoch from n.received_at - r.created_at) / 3600))::numeric, 1)
        from payment_notice n join refund r on r.id::text = n.payload ->> 'ourId'
        where n.payload ->> 'type' = 'refund.completed' and n.received_at >= from_time and n.received_at < to_time)
    ), ${METHOD}, case when ended then now() end
    from span
    on conflict (month) do update
      set figures = excluded.figures, method = excluded.method, published_at = excluded.published_at
      where trust_report.published_at is null`.execute(db);
}
