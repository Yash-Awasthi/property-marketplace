import { bySystem } from "../acting.ts";
import { type Db, sql } from "../db.ts";

/** Hours from sending a listing to its approval that 8 of 10 stayed under in four weeks. Nothing while there are few. */
export async function measureApprovals(db: Db, least = 20): Promise<void> {
  await sql`
    insert into system_run (name, ran_at, details)
    select 'approval-hours', now(), jsonb_build_object('hours', case when count(*) >= ${least}
      then ceil(percentile_cont(0.8) within group (order by extract(epoch from c.decided_at - e.sent) / 3600)) end)
    from offer_check c cross join lateral (
      select max(recorded_at) as sent from offer_event
      where offer_id = c.offer_id and to_status = 'checking' and recorded_at <= c.decided_at) e
    where c.kind = 'approval' and c.decided_by is not null and c.decided_at > now() - interval '28 days' and e.sent is not null
    on conflict (name) do update set ran_at = excluded.ran_at, details = excluded.details`.execute(db);
}

export const approvalHours = bySystem(async (db: Db): Promise<number | null> => {
  const { rows } = await sql<{ hours: number | null }>`
    select (details ->> 'hours')::int as hours from system_run where name = 'approval-hours'`.execute(db);
  return rows[0]?.hours ?? null;
});
