import { createHmac } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import * as clock from "../src/clock.ts";
import { env } from "../src/env.ts";
import { dailyLog, deleteOldLogs } from "../src/log-files.ts";
import type * as senders from "../src/senders.ts";
import { newPhone, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

const failing = vi.hoisted(() => new Set<string>());
vi.mock("../src/senders.ts", async (original) => {
  const real = await original<typeof senders>();
  return {
    sendOutside: async (...args: Parameters<typeof real.sendOutside>) => {
      if (failing.has(args[1].accountId)) throw new Error("provider is away");
      return real.sendOutside(...args);
    },
  };
});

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

const eventsOf = async (id: string) =>
  (
    await t.owner.query("select kind, address, device, details from security_event where account_id = $1 order by id", [
      id,
    ])
  ).rows;

test("the API's database role cannot read contacts, only match or show one's own", async () => {
  const person = await t.signIn("Private number");
  const api = new pg.Client({ connectionString: env.DATABASE_URL });
  await api.connect();
  try {
    for (const column of ["phone_encrypted", "email_encrypted", "phone_hash", "email_hash", "*"]) {
      await expect(api.query(`select ${column} from account limit 1`), column).rejects.toThrow("permission denied");
    }
    expect((await api.query("select * from own_contact()")).rows).toEqual([]);
    await api.query("begin");
    await api.query("select set_config('app.account_id', $1, true)", [person.id]);
    expect((await api.query("select phone is not null as found from own_contact()")).rows).toEqual([{ found: true }]);
    await api.query("rollback");
    expect((await api.query("select * from legal_order")).rows).toEqual([]);
    expect((await api.query("select * from security_event")).rows).toEqual([]);
    await expect(api.query("select * from nominee_of($1)", [person.id])).resolves.toMatchObject({ rows: [] });
    await expect(api.query("delete from security_event")).rejects.toThrow("permission denied");
  } finally {
    await api.end();
  }
});

test("sign-ins, wrong codes and refused staff access leave events without secrets", async () => {
  const phone = newPhone();
  const person = await t.signIn("Watched", phone);
  await t.client().post("/auth/codes", { contact: phone });
  await t.client().post("/auth/sessions", { contact: phone, code: "000000" }, { "user-agent": "Odd browser" });
  await person.get("/staff/queues");
  const events = await eventsOf(person.id);
  expect(events.map((event) => event.kind)).toEqual(["sign_in", "code_wrong", "staff_refused"]);
  expect(events[1]).toMatchObject({ device: "Odd browser", details: { by: "phone" } });
  expect(events[2]).toMatchObject({ address: person.ip, details: { route: "/v1/staff/queues" } });
  expect(JSON.stringify(events)).not.toContain(phone.slice(3));
  await expect(
    t.owner.query("update security_event set kind = 'x' where account_id = $1", [person.id]),
  ).rejects.toThrow();

  const admin = await t.signIn("Reads events");
  await t.makeStaff(admin.id, "admin");
  const read = await admin.post("/staff/security-events", { accountId: person.id, reason: "Asked by the person" });
  expect(read.body.items).toHaveLength(3);
  expect((await person.post("/staff/security-events", { accountId: person.id, reason: "My own" })).status).toBe(403);

  await t.owner.query("alter table security_event disable trigger security_event_fixed");
  await t.owner.query("update security_event set recorded_at = now() - interval '2 years' where account_id = $1", [
    person.id,
  ]);
  await t.owner.query("alter table security_event enable trigger security_event_fixed");
  await clock.deleteOldData(make.worker);
  expect(await eventsOf(person.id)).toEqual([]);
});

test("a nominee is private, and support reads it only with a reason", async () => {
  const phone = newPhone();
  const person = await t.signIn("Plans ahead", phone);
  expect((await person.get("/me/nominee")).body).toEqual({ nominee: null });
  expect((await person.put("/me/nominee", { name: "Me", relation: "Self", contact: phone })).status).toBe(400);
  const nominee = { name: "Asha", relation: "Sister", contact: "+919222222222" };
  await person.put("/me/nominee", { ...nominee, name: "Asha Devi" });
  expect((await person.put("/me/nominee", nominee)).status).toBe(200);
  expect((await person.get("/me/nominee")).body.nominee).toMatchObject(nominee);
  const { rows } = await t.owner.query("select contact_encrypted from nominee where account_id = $1", [person.id]);
  expect(rows[0].contact_encrypted.toString("latin1")).not.toContain("9222222222");

  const [reviewer] = await make.reviewers();
  const support = await t.signIn("Support");
  await t.makeStaff(support.id, "support");
  const ask = { reason: "Death certificate received" };
  expect((await reviewer.post(`/staff/accounts/${person.id}/nominee`, ask)).status).toBe(403);
  expect((await support.post(`/staff/accounts/${person.id}/nominee`, {})).status).toBe(400);
  expect((await support.post(`/staff/accounts/${person.id}/nominee`, ask)).body).toMatchObject(nominee);
  expect((await person.delete("/me/nominee")).status).toBe(204);
  expect((await person.get("/me/nominee")).body).toEqual({ nominee: null });
});

test("the download holds every kind of record and nobody else's", async () => {
  const seller = await t.signIn("Download seller");
  const buyer = await t.signIn("Download buyer");
  const { offerId } = await make.live(seller);
  await buyer.post(`/offers/${offerId}/conversations`, { message: { id: crypto.randomUUID(), body: "Hello there" } });
  await seller.put("/me/nominee", { name: "Asha", relation: "Sister", contact: "asha@example.test" });
  await buyer.post("/complaints", {
    category: "wrong_details",
    subjectType: "offer",
    subjectId: offerId,
    description: "The area is wrong",
  });
  const { body } = await seller.get("/me/data");
  expect(body.account.phone).toBe(seller.phone);
  expect(body.nominee).toMatchObject({ contact: "asha@example.test" });
  expect(body.chats).toHaveLength(1);
  expect(body.papers.length).toBeGreaterThan(1);
  expect(body.checks).toEqual([expect.objectContaining({ kind: "identity", result: "passed" })]);
  expect(body.messages).toEqual([]);
  expect(body.complaints).toEqual([]);
  for (const part of ["visits", "calls", "reviews", "sessions", "noticeChoices", "blocks", "payments", "referrals"]) {
    expect(body, part).toHaveProperty(part);
  }
  expect((await buyer.get("/me/data")).body.complaints).toHaveLength(1);
  expect((await eventsOf(seller.id)).at(-1).kind).toBe("data_downloaded");
});

test("a failed notice is tried again later, five times at most", async () => {
  const person = await t.signIn("Hard to reach");
  const { rows } = await t.owner.query(
    "insert into notification (account_id, dedupe_key, channel, template) values ($1, 'retry', 'sms', 'new_message') returning id",
    [person.id],
  );
  const state = async () =>
    (
      await t.owner.query(
        "select attempts, sent_at is not null as sent, next_try_at > now() as later from notification where id = $1",
        [rows[0].id],
      )
    ).rows[0];
  failing.add(person.id);
  await clock.sendNotices(make.worker);
  await clock.sendNotices(make.worker);
  expect(await state()).toEqual({ attempts: 1, sent: false, later: true });
  await t.owner.query("update notification set next_try_at = now() - interval '1 minute' where id = $1", [rows[0].id]);
  failing.delete(person.id);
  await clock.sendNotices(make.worker);
  expect(await state()).toMatchObject({ attempts: 1, sent: true });
  await t.owner.query("update notification set sent_at = null, attempts = 5, next_try_at = null where id = $1", [
    rows[0].id,
  ]);
  await clock.sendNotices(make.worker);
  expect(await state()).toMatchObject({ attempts: 5, sent: false });
});

test("a file whose check was given up is queued again, once", async () => {
  const person = await t.signIn("Scanner was away");
  const { rows } = await t.owner.query(
    `insert into document (account_id, kind, storage_key, state, created_at)
     values ($1, 'title', 'private/away', 'checking', now() - interval '2 hours') returning id`,
    [person.id],
  );
  await clock.checkFilesAgain(make.worker);
  await clock.checkFilesAgain(make.worker);
  const jobs = await t.owner.query("select 1 from pgboss.job where data ->> 'documentId' = $1", [rows[0].id]);
  expect(jobs.rowCount).toBe(1);
  await t.owner.query("update document set state = 'rejected' where id = $1", [rows[0].id]);
});

test("figures need the secret and name routes, not addresses", async () => {
  const ask = (authorization?: string) =>
    t.app.inject({ url: "/metrics", ...(authorization && { headers: { authorization } }) });
  expect((await ask()).statusCode).toBe(404);
  expect((await ask("Bearer wrong")).statusCode).toBe(404);
  await t.client().get(`/properties/${crypto.randomUUID()}`);
  const reply = await ask(`Bearer ${env.METRICS_TOKEN}`);
  expect(reply.statusCode).toBe(200);
  expect(reply.body).toContain('request_seconds_count{method="GET",route="/v1/properties/:id",status="404"}');
  expect(reply.body).toMatch(/site_jobs_waiting \d+/);
  expect(reply.body).toMatch(/site_orders_late \d+/);
});

test("relay passwords end by themselves and need an account", async () => {
  expect((await t.client().get("/me/relay")).status).toBe(401);
  const person = await t.signIn("Caller");
  expect((await person.get("/me/relay")).body).toEqual({ iceServers: [], relayOnly: false });
  Object.assign(env, { TURN_URLS: ["turn:relay.example.test:3478"], TURN_SECRET: "shared-with-the-relay" });
  const { body } = await person.get("/me/relay");
  Object.assign(env, { TURN_URLS: [], TURN_SECRET: undefined });
  const [server] = body.iceServers;
  expect(body.relayOnly).toBe(true);
  const left = Number(server.username.split(":")[0]) - Date.now() / 1000;
  expect(left).toBeGreaterThan(3 * 3600);
  expect(left).toBeLessThan(5 * 3600);
  expect(server.credential).toBe(createHmac("sha1", "shared-with-the-relay").update(server.username).digest("base64"));
  expect(server.username).not.toContain(person.id);
});

test("there is one log file a day, and old ones go", async () => {
  const folder = await mkdtemp(join(tmpdir(), "marketplace-log-"));
  const quiet = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  const log = dailyLog(folder, "api");
  log.write('{"a":1}\n');
  log.write('{"a":2}\n');
  await log.close();
  quiet.mockRestore();
  const today = `api-${new Date().toISOString().slice(0, 10)}.log`;
  expect(await readFile(join(folder, today), "utf8")).toBe('{"a":1}\n{"a":2}\n');
  await writeFile(join(folder, "api-2020-01-01.log"), "old");
  await writeFile(join(folder, "notes.txt"), "not ours");
  expect(await deleteOldLogs(folder, 366)).toBe(1);
  expect((await readdir(folder)).sort()).toEqual([today, "notes.txt"].sort());
  await rm(folder, { recursive: true, force: true });
});
