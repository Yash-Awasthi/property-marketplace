import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, expect, onTestFailed, test } from "vitest";
import { addDemo, DEMO_PEOPLE } from "../src/demo.ts";
import { startLocal } from "../src/local-postgres.ts";

/** Real processes on their own database, killed without warning while people write. */
const DB_PORT = Number(process.env.TEST_CRASH_DB_PORT);
const API_PORT = Number(process.env.TEST_CRASH_API_PORT);
/** Only the origin the requests claim. Nothing listens there. */
const SITE = "http://site.test";
const url = `http://127.0.0.1:${API_PORT}/v1`;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

let folder = "";
let local: Awaited<ReturnType<typeof startLocal>>;
let owner: pg.Pool;
const running = new Map<string, ChildProcess>();
/** The last things the programs said, shown when something fails. */
const said: string[] = [];
function note(name: string, text: string) {
  said.push(`[${name}] ${text}`);
  if (said.length > 100) said.shift();
}

function start(name: "api" | "worker") {
  const child = spawn(process.execPath, [`src/${name}.ts`], {
    cwd: resolve(import.meta.dirname, ".."),
    env: {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: local.apiUrl,
      WORKER_DATABASE_URL: local.workerUrl,
      PORT: String(API_PORT),
      SITE_URL: SITE,
      FILES_DIR: join(folder, "files"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (data) => note(name, String(data)));
  child.stderr.on("data", (data) => note(name, String(data)));
  child.on("exit", (code) => code && note(name, `stopped with code ${code}\n`));
  running.set(name, child);
}
/** Ends it at once, the way a power cut or a full memory does. */
async function kill(name: string) {
  const child = running.get(name)!;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((done) => child.once("exit", done));
  child.kill("SIGKILL");
  await gone;
}
async function answering() {
  for (const end = Date.now() + 20_000; Date.now() < end; await wait(100)) {
    if (
      await fetch(`${url}/features`).then(
        (reply) => reply.ok,
        () => false,
      )
    )
      return;
  }
  throw new Error(`The API did not come back\n${said.join("")}`);
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "marketplace-crash-"));
  local = await startLocal(join(folder, "pg"), DB_PORT, true);
  await addDemo(local.ownerUrl, join(folder, "files"));
  owner = new pg.Pool({ connectionString: local.ownerUrl, max: 2 });
  owner.on("error", () => {});
  start("api");
  start("worker");
  await answering();
}, 120_000);
afterAll(async () => {
  for (const name of running.keys()) await kill(name);
  await owner.end();
  await local.server.stop();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
}, 30_000);

async function signIn(phone: string) {
  let asked = "";
  const send = (path: string, body: object) =>
    fetch(url + path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: SITE, cookie: asked },
      body: JSON.stringify(body),
    });
  const sent = await send("/auth/codes", { contact: phone });
  asked = sent.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const { text } = (await (await fetch(`${url}/dev/last-text?to=${encodeURIComponent(phone)}`)).json()) as {
    text: string;
  };
  const reply = await send("/auth/sessions", { contact: phone, code: text.slice(0, 6) });
  expect(reply.status).toBe(201);
  const cookie = reply.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  /** Tries again with the same key until there is an answer, as the website does. */
  return async (path: string, body: object, key: string = crypto.randomUUID()) => {
    for (;;) {
      const answer = await fetch(url + path, {
        method: "POST",
        headers: { "content-type": "application/json", origin: SITE, cookie, "idempotency-key": key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      }).catch(() => null);
      if (answer && answer.status < 500 && answer.status !== 429) {
        const text = await answer.text().catch(() => null);
        if (text !== null) return { status: answer.status, body: text ? JSON.parse(text) : null };
      }
      await wait(100 + Math.random() * 200);
    }
  };
}

test("nothing is lost or doubled when the programs and the database are cut off", { timeout: 90_000 }, async () => {
  onTestFailed(() => console.error(said.join("")));
  const buyer = await signIn(DEMO_PEOPLE.buyer[0]);
  const seller = await signIn(DEMO_PEOPLE.owner[0]);
  const { rows: offers } = await owner.query(
    "select o.id from offer o join account a on a.id = o.seller_id where a.display_name = 'Demo Owner' limit 1",
  );
  const first = { id: crypto.randomUUID(), body: "Is it available?" };
  const chat = await buyer(`/offers/${offers[0].id}/conversations`, { message: first });
  const { rows: places } = await owner.query("select id, latitude, longitude from locality where name_en = 'Amlidih'");

  const sent = [first.id];
  let writing = true;
  const writers = [buyer, seller, buyer, seller].map(async (post, line) => {
    for (let index = 0; writing; index++) {
      const message = { id: crypto.randomUUID(), body: `Line ${line}, message ${index}` };
      const reply = await post(`/conversations/${chat.body.id}/messages`, message);
      expect(reply.status).toBeLessThan(300);
      sent.push(message.id);
    }
  });
  let listed = 0;
  const lister = (async () => {
    for (; writing; listed++) {
      const reply = await seller("/offers", {
        publicPlace: "1",
        intent: "sale",
        sellerRole: "owner",
        different: true,
        property: {
          type: "home",
          localityId: places[0].id,
          latitude: places[0].latitude + (Math.floor(listed / 20) - 5) * 0.001,
          longitude: places[0].longitude + ((listed % 20) - 10) * 0.001,
          locationFrom: "map",
          typedAddress: `Crash test house ${listed}, Amlidih, Raipur`,
          pinCode: "492001",
          area: { value: 900 + listed * 40, unit: "sqft" },
          details: {},
          identity: { house: String(7000 + listed), street: "Crash lane" },
        },
      });
      expect(reply.status, JSON.stringify(reply.body)).toBe(201);
    }
  })();
  // People here write faster than the limits allow.
  const limits = setInterval(() => owner.query("delete from rate_limit").catch(() => {}), 150);

  for (let round = 0; round < 3; round++) {
    await wait(1200);
    await kill("api");
    start("api");
    await answering();
    await wait(800);
    await owner.query("select pg_terminate_backend(pid) from pg_stat_activity where usename in ('api', 'worker')");
  }
  await kill("worker");
  await wait(500);
  await local.server.stop();
  await local.server.start();
  // A supervisor starts a program again when it stops by itself.
  await kill("api");
  start("api");
  start("worker");
  await answering();
  await wait(1000);
  writing = false;
  await Promise.all([...writers, lister]);
  clearInterval(limits);

  const { rows: messages } = await owner.query(
    "select id, sequence from message where conversation_id = $1 and kind = 'text' order by sequence",
    [chat.body.id],
  );
  expect(messages.length).toBeGreaterThan(100);
  expect(messages.map((row): string => row.id).sort()).toEqual([...sent].sort());
  expect(messages.map((row) => Number(row.sequence))).toEqual(messages.map((_, index) => index + 1));

  const { rows: houses } = await owner.query(
    "select p.typed_address, count(*)::int as offers from property p join offer o on o.property_id = p.id where p.typed_address like 'Crash test house%' group by p.id, p.typed_address",
  );
  expect(listed).toBeGreaterThan(5);
  expect(houses).toHaveLength(listed);
  expect(houses.every((house) => house.offers === 1)).toBe(true);

  // Jobs that were running in the killed worker are given to the new one.
  await owner.query("update pgboss.job set started_on = started_on - interval '10 minutes' where state = 'active'");
  await expect
    .poll(
      async () =>
        (
          await owner.query(
            "select count(*)::int as left from pgboss.job where name = 'message.notify' and state in ('created', 'retry', 'active')",
          )
        ).rows[0].left,
      { timeout: 45_000, interval: 500 },
    )
    .toBe(0);
  const { rows: failed } = await owner.query("select count(*)::int as count from pgboss.job where state = 'failed'");
  expect(failed[0].count).toBe(0);
});
