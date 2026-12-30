import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { ALARMS, warnOnCall } from "../src/clock/on-call.ts";
import { env } from "../src/env.ts";
import { safeError, scrub } from "../src/log-files.ts";
import { measureSystem } from "../src/metrics.ts";
import { smsPerDay } from "../src/settings.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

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

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFile(new URL(path, root), "utf8");

async function rules() {
  const text = await read("deploy/alerts.yml");
  return text
    .split(/^\s+- alert: /m)
    .slice(1)
    .map((rule) => ({
      name: rule.split(/\r?\n/)[0]!.trim(),
      text: rule,
      owner: /owner: ([a-z-]+)/.exec(rule)?.[1],
      page: /runbook: "docs\/operations\/runbooks\.md#([a-z]+)"/.exec(rule)?.[1],
    }));
}

test("every alarm has a page and an owner", async () => {
  const pages = [...(await read("docs/operations/runbooks.md")).matchAll(/^## (.+?)\s*$/gm)].map((found) => found[1]!);
  const found = await rules();
  for (const rule of found) {
    expect(rule.owner, rule.name).toBeTruthy();
    expect(rule.page, rule.name).toBe(rule.name.toLowerCase());
    expect(pages, rule.name).toContain(rule.name);
  }
  for (const name of Object.keys(ALARMS)) expect(found.map((rule) => rule.name)).toContain(name);
});

test("every figure an alarm uses is given out", async () => {
  await t.client().get("/states");
  const reply = await t.app.inject({ url: "/metrics", headers: { authorization: `Bearer ${env.METRICS_TOKEN}` } });
  expect(reply.statusCode).toBe(200);
  // A figure without a value is left out, so its name is taken from what is measured.
  const named = Object.keys(await measureSystem(t.db)).map(
    (name) => `site_${name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`,
  );
  const used = (await rules()).flatMap((rule) => rule.text.match(/\b(site_\w+|request_seconds\w*)/g) ?? []);
  expect(used.length).toBeGreaterThan(20);
  for (const figure of used) {
    if (/^(site_live_connections|site_page_faults_total|request_seconds)/.test(figure))
      expect(reply.body).toContain(figure);
    else expect(named).toContain(figure);
  }
  expect(reply.body).toContain("# TYPE site_notices_day gauge");
});

test("every figure of the boards is given out", async () => {
  await t.signIn("Counted today");
  const reply = await t.app.inject({ url: "/metrics", headers: { authorization: `Bearer ${env.METRICS_TOKEN}` } });
  expect(reply.body).toMatch(/site_last_day\{what="accounts"\} [1-9]/);
  expect(reply.body).toMatch(/site_waiting_cases\{queue="offers"\} \d/);
  const named = Object.keys(await measureSystem(t.db)).map(
    (name) => `site_${name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}`,
  );
  for (const board of await readdir(new URL("deploy/grafana/boards", root))) {
    const { panels, uid } = JSON.parse(await read(`deploy/grafana/boards/${board}`));
    expect(`${uid}.json`).toBe(board);
    const asked = panels.flatMap((panel: { targets?: { expr: string }[] }) =>
      (panel.targets ?? []).map((one) => one.expr),
    );
    expect(asked.length).toBeGreaterThan(3);
    for (const figure of asked.join(" ").match(/\b(site_\w+|request_seconds\w*)/g) ?? []) {
      expect(named.includes(figure) || reply.body.includes(figure), figure).toBe(true);
    }
  }
});

const said: string[] = [];
const send = async (_to: string, text: string) => void said.push(text);
const hear = async () => {
  await t.owner.query("delete from system_run where name = 'alert'");
  said.length = 0;
  await warnOnCall(make.worker, send, "a@b.in", "");
  return said.join();
};
const row = (name: string, details: object, error: string | null = null) =>
  t.owner.query(
    `insert into system_run (name, ran_at, details, error) values ($1, now() - interval '1 hour', $2, $3)
     on conflict (name) do update set ran_at = excluded.ran_at, details = excluded.details, error = excluded.error`,
    [name, JSON.stringify(details), error],
  );

test("alarms go off", async () => {
  await t.owner.query(
    `insert into rate_limit (bucket, hits, resets_at)
     values ('sms:notice:' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'), $1, now() + interval '2 days')
     on conflict (bucket) do update set hits = excluded.hits`,
    [smsPerDay + 1],
  );
  await row("search-compare", { different: 2 });
  await row("file-sweep", { files: 10, unnamed: 4, removed: 0, stopped: true });
  await row("backup", { result: "files missing" });
  await row("made-up-task", { every: 60 }, "no");
  await t.owner.query(
    "insert into search_change (property_id, changed_at) values (gen_random_uuid(), now() - interval '1 minute')",
  );
  await t.owner.query(
    `insert into pgboss.instance (id, host, pid, version, node_version, heartbeat_seconds, supervise, schedule,
       migrate, persist_queue_stats, persist_warnings, started_on, heartbeat_on)
     values (gen_random_uuid(), 'gone', 1, '0', '0', 30, true, true, false, false, false,
       now() - interval '1 hour', now() - interval '10 minutes')`,
  );

  const text = await hear();
  expect(text).toContain("text messages of today are used up");
  expect(text).toContain(`of the ${smsPerDay} text messages of today are used`);
  expect(text).toContain("2 search rows were wrong");
  expect(text).toContain("4 stored files have no row");
  expect(text).toContain("the last backup failed or lacks files");
  expect(text).toMatch(/\d+ regular tasks keep failing/);
  expect(text).toMatch(/the search is \d+ seconds behind/);
  expect(text).toContain("1 programs stopped reporting");
  expect((await measureSystem(t.db)).searchLateSeconds).toBeGreaterThan(10);
});

test("cases, offers, searches and the cleaning that wait too long are told of", async () => {
  const found = await measureSystem(t.db);
  expect(found).toMatchObject({ urgentReportHours: 0, offersOverdue: 0, savedSearchesLate: 0, cleaningStayed: 0 });
  expect(Object.values(found.oldestCaseHours).every((hours) => hours === 0)).toBe(true);
  const wrong = {
    ...found,
    oldestCaseHours: { offers: 25, matches: 2 },
    urgentReportHours: 1.5,
    offersOverdue: 3,
    savedSearchesLate: 4,
    cleaningStayed: 3,
  };
  const told = ["CaseWaiting", "UrgentReportWaiting", "OffersOverdue", "SavedSearchesLate", "CleaningStuck"];
  expect(told.map((name) => ALARMS[name]!(wrong))).toEqual([
    "cases wait more than a day in offers",
    "an urgent report waits more than an hour",
    "3 offers were not asked about or paused",
    "4 saved searches are late",
    "the cleaning of old rows stays at one table",
  ]);
});

test("the outside watcher hears each time, but not while our own message cannot be sent", async () => {
  let asked = 0;
  const watcher = createServer((_request, response) => {
    asked++;
    response.statusCode = asked === 1 ? 500 : 200;
    response.end();
  });
  await new Promise<void>((done) => watcher.listen(0, "127.0.0.1", done));
  const address = `http://127.0.0.1:${(watcher.address() as { port: number }).port}/sign`;
  try {
    // A wrong answer is no fault of the clock.
    await warnOnCall(make.worker, send, undefined, address);
    await warnOnCall(make.worker, send, undefined, address);
    expect(asked).toBe(2);

    await t.owner.query("delete from system_run where name = 'alert'");
    const broken = async () => {
      throw new Error("down");
    };
    await expect(warnOnCall(make.worker, broken, "a@b.in", address)).rejects.toThrow("down");
    await warnOnCall(make.worker, send, "a@b.in", address);
    expect(asked).toBe(2);
    expect((await measureSystem(t.db)).alertUnsent).toBe(1);
  } finally {
    watcher.close();
  }
});

test("errors lose the values they carry", () => {
  const error = Object.assign(new Error('invalid input syntax for type uuid: "Ramesh Kumar"'), {
    code: "22P02",
    detail: "Key (phone)=(+919812345678) already exists.",
    where: "a@b.in",
  });
  const text = JSON.stringify(safeError(new AggregateError([error], "1 tasks failed")));
  expect(text).not.toMatch(/Ramesh|9812345678|a@b\.in/);
  expect(text).toContain("22P02");
  expect(scrub("GET /x?q=Shankar+Nagar ramesh@example.in 98123 45678")).toBe("GET /x [email] [number]");
  expect(scrub("public/0198c2a4-1111-7000-8000-123456789012.jpg")).toBe(
    "public/0198c2a4-1111-7000-8000-123456789012.jpg",
  );
});

test("the request log holds no names, numbers, addresses, searched words or tokens", async () => {
  const folder = await mkdtemp(join(tmpdir(), "marketplace-log-"));
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("LOG_DIR", folder);
  vi.resetModules();
  try {
    const { buildApp } = await import("../src/app.ts");
    const { connect, sql } = await import("../src/db.ts");
    const { asSystem } = await import("../src/acting.ts");
    const db = connect(env.DATABASE_URL, 2);
    const app = await buildApp(db);
    // What the database says about these two holds the value itself.
    app.get("/boom/twice", async () => {
      const add = sql`insert into rate_limit (bucket, hits, resets_at) values ('t:+919812345678', 1, now())`;
      await asSystem(() => add.execute(db));
      await asSystem(() => add.execute(db));
    });
    app.get("/boom/uuid", async () => sql`select ${"Ramesh Kumar"}::uuid`.execute(db));
    const headers = { origin: env.SITE_URL };
    await app.inject({ url: "/v1/search?intent=sale&q=Shankar+Nagar" });
    await app.inject({ url: "/v1/shared-visits/secret-token-1234567890" });
    await app.inject({
      method: "POST",
      url: "/v1/auth/codes",
      headers,
      payload: { contact: "ramesh@example.in", name: "Ramesh Kumar", message: "Flat 4, Shankar Nagar" },
    });
    expect((await app.inject({ url: "/boom/twice" })).statusCode).toBe(500);
    expect((await app.inject({ url: "/boom/uuid" })).statusCode).toBe(500);
    await app.close();
    await db.destroy();
    const lines = (
      await Promise.all((await readdir(folder)).map((name) => readFile(join(folder, name), "utf8")))
    ).join();
    expect(lines).toContain("request failed");
    expect(lines).toContain("23505");
    expect(lines).not.toMatch(/Ramesh|Shankar|9812345678|ramesh@|secret-token/);
  } finally {
    vi.unstubAllEnvs();
    await rm(folder, { recursive: true, force: true });
  }
});
