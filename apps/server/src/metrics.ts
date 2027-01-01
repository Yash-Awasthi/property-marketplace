import { statfs } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import { bySystem } from "./acting.ts";
import { lateSearches, overdueOffers, URGENT } from "./clock.ts";
import { same, sha256 } from "./crypto.ts";
import { type Db, sql, type Trx } from "./db.ts";
import { env } from "./env.ts";
import { AppError } from "./errors.ts";
import { waitingWork } from "./modules/staff.ts";
import { mapsPerMonth, settings, smsPerDay, switches } from "./settings.ts";

const LIMITS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
interface Timing {
  buckets: number[];
  count: number;
  sum: number;
}

/** Work that must not be left behind: removed files and kept pages. */
const CLEANUP = ["edge.purge", "files.settle", "files.remove", "pages.refresh"];

/** The smallest free share among the disks this server writes to. */
async function diskFreeShare(): Promise<number | null> {
  const shares: number[] = [];
  for (const folder of [env.FILES_DIR, env.LOG_DIR, env.BACKUP_DIR]) {
    const found = folder ? await statfs(folder).catch(() => null) : null;
    if (found?.blocks) shares.push(found.bavail / found.blocks);
  }
  return shares.length ? Math.min(...shares) : null;
}

/**
 * Processes that stopped reporting to the job queue without saying goodbye, and have no successor.
 * Every API and worker process reports there every half minute.
 */
const silentProcesses = sql`(
  with p as (
    select id, host, started_on, heartbeat_on, stopped_on,
      case when not supervise then 'api'
        when workers @> '[{"queue":"media.process"}]' then 'media' else 'send' end as part
    from pgboss.instance)
  select count(*) from p where stopped_on is null
    and heartbeat_on between now() - interval '7 days' and now() - interval '2 minutes'
    and not exists (select 1 from p n where n.host = p.host and n.part = p.part and n.started_on > p.heartbeat_on))`;

/** What a person on call needs to know. The alert and /metrics share it. */
export const measureSystem = bySystem(async (db: Db) => {
  const { rows } = await sql<{
    jobsWaiting: number;
    oldestJobSeconds: number;
    jobsFailed: number;
    cleanupFailing: number;
    tasksFailing: number;
    complaintsLate: number;
    ordersLate: number;
    ordersNear: number;
    incidentsNear: number;
    noticesFailed: number;
    tasksLate: number;
    /** Notices by text message. */
    smsToday: number;
    smsCodesToday: number;
    mapsThisMonth: number;
    backupHours: number | null;
    /** 1 when the last backup failed or missed files that the database names. */
    backupFaulty: number;
    /** Null where the database keeps no copy of its log. */
    logCopySeconds: number | null;
    /** As the clock last saw it: the API may not read the list of changes. */
    searchLateSeconds: number;
    searchRowsDifferent: number;
    filesWithoutRow: number;
    filesStuck: number;
    picturesWaitingHours: number;
    silentProcesses: number;
    databaseConnectionShare: number;
    alertUnsent: number;
    urgentReportHours: number;
    /** Runs of the cleaning in a row that ended at the same table. */
    cleaningStayed: number;
  }>`
    select
      (select count(*) from pgboss.job where state in ('created', 'retry') and start_after <= now() and name <> 'failed')::int as jobs_waiting,
      (select coalesce(extract(epoch from now() - min(start_after)), 0) from pgboss.job
        where state in ('created', 'retry') and start_after <= now() and name <> 'failed')::float as oldest_job_seconds,
      (select count(*) from pgboss.job where name = 'failed' and created_on > now() - interval '1 hour')::int as jobs_failed,
      (select count(*) from pgboss.job where name = any(${CLEANUP}::text[])
        and ((state = 'retry' and retry_count >= 3) or (state = 'failed' and completed_on > now() - interval '1 hour')))::int as cleanup_failing,
      (select count(*) from system_run where name <> 'backup' and details <> '{}'::jsonb and error is not null
        and ran_at < now() - interval '15 minutes')::int as tasks_failing,
      (select count(*) from complaint where resolved_at is null and resolve_by < now())::int as complaints_late,
      (select late from open_orders()) as orders_late,
      (select near from open_orders()) as orders_near,
      (select near from open_incidents()) as incidents_near,
      (select count(*) from notification where sent_at is null and (result in ('given_up', 'uncertain') or attempts >= 5)
        and coalesce(next_try_at, handed_over_at, created_at) > now() - interval '1 day')::int as notices_failed,
      -- Late by more than twice the interval. The scheduler saves the interval beside the last good run.
      (select count(*) from system_run where details ? 'every' and ran_at < now() - make_interval(secs => greatest(3 * (details ->> 'every')::int, 300)))::int as tasks_late,
      coalesce((select hits from rate_limit
        where bucket = 'sms:notice:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD')), 0) as sms_today,
      coalesce((select hits from rate_limit
        where bucket = 'sms:code:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD')), 0) as sms_codes_today,
      coalesce((select hits from rate_limit
        where bucket = 'map:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')), 0) as maps_this_month,
      (select extract(epoch from now() - ran_at) / 3600 from system_run where name = 'backup')::float as backup_hours,
      (select count(*) from system_run where name = 'backup' and details ->> 'result' <> 'ok')::int as backup_faulty,
      (select case when current_setting('archive_mode') <> 'off'
        then extract(epoch from now() - coalesce(last_archived_time, stats_reset)) end from pg_stat_archiver)::float as log_copy_seconds,
      coalesce((select (details ->> 'searchLate')::float from system_run where name = 'watch'), 0) as search_late_seconds,
      coalesce((select (details ->> 'different')::int from system_run where name = 'search-compare'), 0) as search_rows_different,
      coalesce((select (details ->> 'unnamed')::int - case when details ->> 'stopped' = 'true' then 0 else (details ->> 'removed')::int end
        from system_run where name = 'file-sweep'), 0) as files_without_row,
      (select count(*) from media where state = 'checking' and screening is null
        and created_at < now() - interval '1 hour')::int as files_stuck,
      coalesce((select extract(epoch from now() - min(created_at)) / 3600 from media
        where screening in ('waiting', 'doubtful') and state = 'checking'), 0)::float as pictures_waiting_hours,
      ${silentProcesses}::int as silent_processes,
      ((select count(*) from pg_stat_activity where datname is not null)::float
        / current_setting('max_connections')::int)::float as database_connection_share,
      (select count(*) from system_run where name = 'alert' and details ? 'unsent')::int as alert_unsent,
      coalesce((select extract(epoch from now() - min(created_at)) / 3600 from complaint
        where resolved_at is null and urgent_lowered_by is null and category = any(${URGENT}::text[])), 0)::float
        as urgent_report_hours,
      coalesce((select (details ->> 'stayed')::int from system_run where name = 'retention'), 0) as cleaning_stayed`.execute(
    db,
  );
  const work = Object.entries(await waitingWork(db as unknown as Trx));
  return {
    ...rows[0]!,
    oldestCaseHours: Object.fromEntries(work.map(([queue, { hours }]) => [queue, hours])),
    waitingCases: Object.fromEntries(work.map(([queue, { cases }]) => [queue, cases])),
    offersOverdue: switches.jobAvailability ? await overdueOffers(db) : 0,
    savedSearchesLate: switches.jobAlerts ? await lateSearches(db) : 0,
    diskFreeShare: await diskFreeShare(),
    smsLimit: smsPerDay,
    smsCodesLimit: settings.sms.codesPerDay,
    mapsLimit: mapsPerMonth,
  };
});

const noticesByResult = bySystem(async (db: Db) => {
  const { rows } = await sql<{ result: string; count: number }>`
    select coalesce(result, case when sent_at is null then 'waiting' else 'sent' end) as result, count(*)::int as count
    from notification where created_at > now() - interval '1 day' group by 1`.execute(db);
  return rows;
});

/**
 * The business in the last 24 hours. An id holds its time, so the key finds the newest rows without another index.
 * What was made more than 30 days ago and is published or paid only now is not counted.
 */
const lastDay = bySystem(async (db: Db) => {
  const { rows } = await sql<Record<string, number>>`
    select
      (select count(*) from account where id > (select uuidv7('-1 day'::interval)))::int as accounts,
      (select count(*) from offer where id > (select uuidv7('-30 days'::interval)) and status = 'live'
        and published_at > now() - interval '1 day')::int as listings,
      (select count(*) from conversation where id > (select uuidv7('-1 day'::interval)))::int as enquiries,
      (select count(*) from held_message where id > (select uuidv7('-1 day'::interval)))::int as held_messages,
      (select count(*) from complaint where id > (select uuidv7('-1 day'::interval)))::int as reports,
      (select count(*) from payment where id > (select uuidv7('-30 days'::interval))
        and paid_at > now() - interval '1 day')::int as payments,
      (select coalesce(sum(amount_paise), 0) / 100 from payment where id > (select uuidv7('-30 days'::interval))
        and paid_at > now() - interval '1 day')::float as rupees`.execute(db);
  return rows[0]!;
});

/** Faults that browsers told of since this process started. */
let pageFaults = 0;
export const countPageFault = () => {
  pageFaults++;
};

const snake = (name: string) => `site_${name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`;

export function metrics(app: FastifyInstance, db: Db) {
  const timings = new Map<string, Timing>();

  app.addHook("onResponse", async (request, reply) => {
    // The route's pattern, never the address, so no id becomes a label.
    const route = request.routeOptions.url ?? "none";
    const key = `method="${request.method}",route="${route}",status="${reply.statusCode}"`;
    const seconds = reply.elapsedTime / 1000;
    const timing = timings.get(key) ?? { buckets: LIMITS.map(() => 0), count: 0, sum: 0 };
    timing.count++;
    timing.sum += seconds;
    for (const [index, limit] of LIMITS.entries()) if (seconds <= limit) timing.buckets[index]!++;
    timings.set(key, timing);
  });

  app.get("/metrics", async (request, reply) => {
    const given = request.headers.authorization?.replace(/^Bearer /, "") ?? "";
    if (!env.METRICS_TOKEN || !same(sha256(given), sha256(env.METRICS_TOKEN))) throw new AppError("NOT_FOUND");
    const lines = ["# TYPE request_seconds histogram"];
    for (const [key, { buckets, count, sum }] of timings) {
      for (const [index, limit] of LIMITS.entries()) {
        lines.push(`request_seconds_bucket{${key},le="${limit}"} ${buckets[index]}`);
      }
      lines.push(`request_seconds_bucket{${key},le="+Inf"} ${count}`);
      lines.push(`request_seconds_sum{${key}} ${sum.toFixed(4)}`, `request_seconds_count{${key}} ${count}`);
    }
    // The live connections of this process only.
    const { oldestCaseHours, waitingCases, ...system } = await measureSystem(db);
    const figures = { ...system, liveConnections: app.websocketServer?.clients.size ?? 0 };
    for (const [name, value] of Object.entries(figures)) {
      const label = snake(name);
      if (value !== null) lines.push(`# TYPE ${label} gauge`, `${label} ${value}`);
    }
    lines.push("# TYPE site_oldest_case_hours gauge");
    for (const [queue, hours] of Object.entries(oldestCaseHours)) {
      lines.push(`site_oldest_case_hours{queue="${queue}"} ${hours.toFixed(2)}`);
    }
    lines.push("# TYPE site_waiting_cases gauge");
    for (const [queue, cases] of Object.entries(waitingCases))
      lines.push(`site_waiting_cases{queue="${queue}"} ${cases}`);
    lines.push("# TYPE site_last_day gauge");
    for (const [what, count] of Object.entries(await lastDay(db))) lines.push(`site_last_day{what="${what}"} ${count}`);
    lines.push("# TYPE site_page_faults_total counter", `site_page_faults_total ${pageFaults}`);
    lines.push("# TYPE site_notices_day gauge");
    for (const { result, count } of await noticesByResult(db)) {
      lines.push(`site_notices_day{result="${result}"} ${count}`);
    }
    return reply.type("text/plain; version=0.0.4").send(`${lines.join("\n")}\n`);
  });
}
