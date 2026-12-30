import { type Db, sql } from "./db.ts";

export interface Task {
  name: string;
  /** Seconds from the start of one run to the start of the next. */
  every: number;
  /** Seconds after which a run counts as lost, and may start again. */
  limit: number;
  run: (db: Db) => Promise<unknown>;
  on?: () => boolean;
  /** Reads whole tables. Two of these at once make people wait, so the next one begins when the last has ended. */
  heavy?: boolean;
  /** Once a day, between one and five in India, when few people are here. */
  night?: boolean;
}

/** After a failure a rare task comes again sooner than its usual time. */
const RETRY = 300;
/** Tasks this rare may take long. They leave places free, so that notices and calls never wait for them. */
const RARE = 3600;
const KEPT_FREE = 2;

interface Last {
  name: string;
  mark: string | null;
  age: number | null;
  ended: boolean;
  failed: boolean;
}

const hourInIndia = () => new Date(Date.now() + 330 * 60_000).getUTCHours();

const isRunning = (task: Task, last: Last | undefined) =>
  last !== undefined && last.age !== null && !last.ended && last.age <= task.limit;

const NIGHT = { from: 1, to: 5, soonest: 20 * 3600, latest: 36 * 3600 };

export function isDue(task: Task, last: Last | undefined, hour = hourInIndia()): boolean {
  if (!last || last.age === null) return true;
  if (!last.ended) return last.age > task.limit;
  // A worker that was off at night catches up by day.
  if (task.night && !last.failed)
    return last.age >= (hour >= NIGHT.from && hour < NIGHT.to ? NIGHT.soonest : NIGHT.latest);
  return last.age >= (last.failed ? Math.min(task.every, RETRY) : task.every);
}

/** Of several workers only one gets the run, because each names the start it saw before. */
async function claim(db: Db, task: Task, mark: string | null): Promise<string | undefined> {
  const { rows } = await sql<{ mark: string }>`
    insert into system_run as r (name, started_at, details)
    values (${task.name}, now(), ${JSON.stringify({ every: task.every })}::jsonb)
    -- What a task counts from run to run stays.
    on conflict (name) do update set started_at = now(), details = r.details || excluded.details
    where r.started_at::text is not distinct from ${mark}::text
    returning r.started_at::text as mark`.execute(db);
  return rows[0]?.mark;
}

async function runOnce(db: Db, task: Task, mark: string): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("took too long")), task.limit * 1000);
  });
  let problem: string | null = null;
  try {
    await Promise.race([task.run(db), late]);
  } catch (error) {
    console.error(`task ${task.name} failed`, error);
    problem = (error as Error).message.slice(0, 200) || "failed";
  } finally {
    clearTimeout(timer);
  }
  // ran_at is the last run that went well. What is late is counted from it. A run that was given up says nothing about the next.
  await sql`
    update system_run set finished_at = now(), error = ${problem}, ran_at = case when ${problem}::text is null then now() else ran_at end
    where name = ${task.name} and started_at::text = ${mark}`.execute(db);
}

/**
 * Gives every task its own times. The last run is in the database, so a worker that was away
 * does at once what is due, each task once. A slow or failing task holds up only itself.
 */
export function schedule(db: Db, tasks: readonly Task[], together = 4) {
  const running = new Map<string, Promise<void>>();
  const rare = new Set(tasks.filter((task) => task.every >= RARE).map((task) => task.name));
  const placesFor = (task: Task) =>
    rare.has(task.name)
      ? Math.max(1, together - KEPT_FREE) - [...running.keys()].filter((name) => rare.has(name)).length
      : together - running.size;
  let looking = false;

  async function look(): Promise<void> {
    if (looking) return;
    looking = true;
    try {
      const { rows } = await sql<Last>`
        select name, started_at::text as mark, extract(epoch from now() - started_at)::float as age,
          coalesce(finished_at >= started_at, false) as ended, error is not null as failed
        from system_run`.execute(db);
      const last = new Map(rows.map((row) => [row.name, row]));
      // Also one of another worker.
      let busy = tasks.some((task) => task.heavy && (running.has(task.name) || isRunning(task, last.get(task.name))));
      for (const task of tasks) {
        if (running.size >= together) break;
        if (placesFor(task) <= 0 || running.has(task.name)) continue;
        if (task.on?.() === false || !isDue(task, last.get(task.name))) continue;
        if (task.heavy && busy) continue;
        const mark = await claim(db, task, last.get(task.name)?.mark ?? null);
        if (!mark) continue;
        busy ||= task.heavy === true;
        const work = runOnce(db, task, mark)
          .catch((error) => console.error(`task ${task.name} not saved`, error))
          .finally(() => running.delete(task.name));
        running.set(task.name, work);
      }
    } finally {
      looking = false;
    }
  }

  return {
    look,
    /** Until everything that was started has ended. */
    settled: async () => {
      await Promise.all(running.values());
    },
    /** A task that is switched off is not late. */
    forgetOff: async () => {
      const off = tasks.filter((task) => task.on?.() === false).map((task) => task.name);
      if (off.length) await sql`update system_run set details = '{}' where name = any(${off}::text[])`.execute(db);
    },
  };
}
