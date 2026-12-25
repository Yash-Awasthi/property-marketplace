import type { FastifyInstance } from "fastify";
import { bySystem } from "./acting.ts";
import { same, sha256 } from "./crypto.ts";
import { type Db, sql } from "./db.ts";
import { env } from "./env.ts";
import { AppError } from "./errors.ts";

const LIMITS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
interface Timing {
  buckets: number[];
  count: number;
  sum: number;
}

/** What a person on call needs to know, counted from the database. Shared with the alert. */
export const measureSystem = bySystem(async (db: Db) => {
  const { rows } = await sql<{
    jobsWaiting: number;
    oldestJobSeconds: number;
    jobsFailed: number;
    complaintsLate: number;
    ordersLate: number;
    ordersNear: number;
    incidentsNear: number;
    noticesFailed: number;
    tasksLate: number;
    smsToday: number;
    mapsThisMonth: number;
    backupHours: number | null;
    /** 1 when the last backup failed or missed files that the database names. */
    backupFaulty: number;
  }>`
    select
      (select count(*) from pgboss.job where state in ('created', 'retry') and start_after <= now() and name <> 'failed')::int as jobs_waiting,
      (select coalesce(extract(epoch from now() - min(start_after)), 0) from pgboss.job
        where state in ('created', 'retry') and start_after <= now() and name <> 'failed')::float as oldest_job_seconds,
      (select count(*) from pgboss.job where name = 'failed' and created_on > now() - interval '1 hour')::int as jobs_failed,
      (select count(*) from complaint where resolved_at is null and resolve_by < now())::int as complaints_late,
      (select late from open_orders()) as orders_late,
      (select near from open_orders()) as orders_near,
      (select near from open_incidents()) as incidents_near,
      (select count(*) from notification where sent_at is null and (result in ('given_up', 'uncertain') or attempts >= 5)
        and coalesce(next_try_at, handed_over_at, created_at) > now() - interval '1 day')::int as notices_failed,
      -- Late by more than twice the interval. The scheduler saves the interval beside the last good run.
      (select count(*) from system_run where details ? 'every' and ran_at < now() - make_interval(secs => greatest(3 * (details ->> 'every')::int, 300)))::int as tasks_late,
      coalesce((select hits from rate_limit
        where bucket = 'sms:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD')), 0) as sms_today,
      coalesce((select hits from rate_limit
        where bucket = 'map:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')), 0) as maps_this_month,
      (select extract(epoch from now() - ran_at) / 3600 from system_run where name = 'backup')::float as backup_hours,
      (select count(*) from system_run where name = 'backup' and details ->> 'result' <> 'ok')::int as backup_faulty`.execute(
    db,
  );
  return rows[0]!;
});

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
    for (const [name, value] of Object.entries(await measureSystem(db))) {
      const label = `site_${name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`;
      if (value !== null) lines.push(`# TYPE ${label} gauge`, `${label} ${value}`);
    }
    return reply.type("text/plain; version=0.0.4").send(`${lines.join("\n")}\n`);
  });
}
