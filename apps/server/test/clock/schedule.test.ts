import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { TASKS } from "../../src/clock.ts";
import { sql } from "../../src/db.ts";
import { measureSystem } from "../../src/metrics.ts";
import { schedule, type Task } from "../../src/schedule.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});
beforeEach(() => t.owner.query("delete from system_run where name like 'test-%'"));

const age = (name: string, interval: string) =>
  t.owner.query(
    "update system_run set started_at = started_at - $2::interval, finished_at = finished_at - $2::interval, ran_at = ran_at - $2::interval where name = $1",
    [name, interval],
  );
const lastOf = async (name: string) =>
  (await t.owner.query("select error, finished_at >= started_at as ended from system_run where name = $1", [name]))
    .rows[0];

function counting(name: string, more: Partial<Task> = {}) {
  const runs = { count: 0 };
  const task: Task = {
    name,
    every: 60,
    limit: 30,
    run: async () => {
      runs.count++;
    },
    ...more,
  };
  return { task, runs };
}

test("a run that was given up does not end the one after it", async () => {
  const ends: (() => void)[] = [];
  const { task } = counting("test-late", { run: () => new Promise<void>((done) => ends.push(done)) });
  const [first, second] = [schedule(make.worker, [task]), schedule(make.worker, [task])];
  await first.look();
  await age(task.name, "31 seconds");
  await second.look();
  expect(ends).toHaveLength(2);
  ends[0]!();
  await first.settled();
  expect((await lastOf(task.name)).ended).toBeNull();
  ends[1]!();
  await second.settled();
  expect((await lastOf(task.name)).ended).toBe(true);
});

test("tasks that read whole tables never run together, also in two workers", async () => {
  const ends: (() => void)[] = [];
  const run = () => new Promise<void>((done) => ends.push(done));
  const tasks = ["test-heavy-1", "test-heavy-2"].map((name) => counting(name, { heavy: true, run }).task);
  const { task: light, runs } = counting("test-light");
  const [first, second] = [schedule(make.worker, [...tasks, light]), schedule(make.worker, tasks)];
  await first.look();
  await second.look();
  expect(ends).toHaveLength(1);
  expect(runs.count).toBe(1);
  ends[0]!();
  await first.settled();
  await second.look();
  expect(ends).toHaveLength(2);
  ends[1]!();
  await second.settled();
  // One that was lost holds the others up only until its limit.
  await t.owner.query("update system_run set finished_at = null where name = 'test-heavy-1'");
  await age("test-heavy-2", "61 seconds");
  await first.look();
  expect(ends).toHaveLength(2);
  await age("test-heavy-1", "31 seconds");
  await t.owner.query("update system_run set finished_at = null where name = 'test-heavy-1'");
  await second.look();
  expect(ends).toHaveLength(3);
  ends[2]!();
  await second.settled();
});

test("a task runs at its own time, once, whichever of two workers looks first", async () => {
  const { task, runs } = counting("test-once");
  const workers = [schedule(make.worker, [task]), schedule(make.worker, [task])];
  const all = async () => {
    await Promise.all(workers.map((worker) => worker.look()));
    await Promise.all(workers.map((worker) => worker.settled()));
  };
  await all();
  await all();
  expect(runs.count).toBe(1);
  await age(task.name, "61 seconds");
  await all();
  expect(runs.count).toBe(2);
  // Three days away are one run, not thousands.
  await age(task.name, "3 days");
  await all();
  await all();
  expect(runs.count).toBe(3);
});

test("a slow or failing task holds up only itself", async () => {
  let release = () => {};
  const slow = counting("test-slow", { run: () => new Promise<void>((done) => (release = done)) });
  const broken = counting("test-broken", { every: 3600, run: () => Promise.reject(new Error("no luck")) });
  const quick = counting("test-quick");
  const worker = schedule(make.worker, [slow.task, broken.task, quick.task]);
  await worker.look();
  await expect.poll(() => quick.runs.count).toBe(1);
  await expect.poll(async () => (await lastOf("test-broken"))?.error).toBe("no luck");
  expect((await lastOf("test-slow")).ended).not.toBe(true);
  // It has run before its end is written down, and until then it is not started again.
  await expect.poll(async () => (await lastOf("test-quick")).ended).toBe(true);
  await age("test-quick", "2 minutes");
  await worker.look();
  await expect.poll(() => quick.runs.count).toBe(2);
  release();
  await worker.settled();
});

test("rare tasks that take long leave room for the others", async () => {
  const ends: (() => void)[] = [];
  const run = () => new Promise<void>((done) => ends.push(done));
  const daily = [1, 2, 3, 4].map((at) => counting(`test-daily-${at}`, { every: 86_400, run }).task);
  const quick = counting("test-quick");
  const worker = schedule(make.worker, [...daily, quick.task]);
  await worker.look();
  await expect.poll(() => quick.runs.count).toBe(1);
  expect(ends).toHaveLength(2);
  for (const end of ends) end();
  await worker.settled();
  await worker.look();
  expect(ends).toHaveLength(4);
  for (const end of ends) end();
  await worker.settled();
});

test("a run that takes too long is named, and the next worker may start it", async () => {
  const stuck = counting("test-stuck", { limit: 0.05, run: () => new Promise(() => {}) });
  const worker = schedule(make.worker, [stuck.task]);
  await worker.look();
  await worker.settled();
  expect((await lastOf("test-stuck")).error).toBe("took too long");
});

test("a late task is counted for the person on call", async () => {
  const { task } = counting("test-late", { every: 200 });
  const worker = schedule(make.worker, [task]);
  await worker.look();
  await worker.settled();
  const before = (await measureSystem(make.worker)).tasksLate;
  await age(task.name, "11 minutes");
  expect((await measureSystem(make.worker)).tasksLate).toBe(before + 1);
});

test("every task has a name of its own and time to finish", () => {
  expect(new Set(TASKS.map((task) => task.name)).size).toBe(TASKS.length);
  for (const task of TASKS) expect(task.limit).toBeGreaterThanOrEqual(30);
});

test("what a task counts from run to run is still there in the next one", async () => {
  const seen: (number | null)[] = [];
  const { task } = counting("test-counter", {
    run: async (db) => {
      const { rows } = await sql<{ stayed: number | null }>`
        select (details ->> 'stayed')::int as stayed from system_run where name = 'test-counter'`.execute(db);
      seen.push(rows[0]!.stayed);
      await sql`update system_run set details = details || jsonb_build_object('stayed', ${(rows[0]!.stayed ?? 0) + 1}::int)
        where name = 'test-counter'`.execute(db);
    },
  });
  const worker = schedule(make.worker, [task]);
  for (let i = 0; i < 3; i++) {
    await worker.look();
    await worker.settled();
    await age(task.name, "61 seconds");
  }
  expect(seen).toEqual([null, 1, 2]);
});
