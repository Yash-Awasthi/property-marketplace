import { execFile } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { buildApp } from "../../src/app.ts";
import { connect, type Db } from "../../src/db.ts";
import { env } from "../../src/env.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { startJobs, stopJobs } from "../../src/jobs.ts";
import { lastText } from "../../src/sms.ts";

const NAME = "roles_test";
// An own database that starts empty, with the switch as in production. This runs before the settings are read.
const before = vi.hoisted(() => {
  const kept = { DATABASE_URL: process.env.DATABASE_URL, STAFF_PASSKEY: process.env.STAFF_PASSKEY };
  process.env.STAFF_PASSKEY = "on";
  process.env.DATABASE_URL = `postgres://api:dev-only@localhost:${process.env.TEST_DB_PORT}/roles_test`;
  return kept;
});

const url = (database: string) => `postgres://owner:dev-only@localhost:${process.env.TEST_DB_PORT}/${database}`;
const manage = async (...args: string[]) =>
  (
    await promisify(execFile)(process.execPath, ["src/manage.ts", ...args], {
      cwd: resolve(import.meta.dirname, "../.."),
      env: { ...process.env, OWNER_DATABASE_URL: url(NAME) },
    })
  ).stdout;

let main: pg.Client;
let owner: pg.Client;
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  main = new pg.Client({ connectionString: url(process.env.TEST_DATABASE!) });
  await main.connect();
  await main.query(`create database ${NAME}`);
  await manage("migrate");
  owner = new pg.Client({ connectionString: url(NAME) });
  await owner.connect();
  db = connect(env.DATABASE_URL, 5);
  await startJobs(env.DATABASE_URL);
  app = await buildApp(db);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  await stopJobs();
  await db.destroy();
  await owner.end();
  await main.query(`drop database ${NAME} with (force)`);
  await main.end();
  Object.assign(process.env, before);
});

function client(cookie?: string) {
  const ip = `10.${randomBytes(3).join(".")}`;
  const jar = new Map<string, string>(cookie ? [[SESSION_COOKIE, cookie]] : []);
  const call = async (method: "GET" | "POST" | "DELETE", path: string, body?: object) => {
    const response = await app.inject({
      method,
      url: `/v1${path}`,
      remoteAddress: ip,
      headers: {
        origin: env.SITE_URL,
        "accept-language": "en",
        ...(jar.size && { cookie: [...jar].map((pair) => pair.join("=")).join("; ") }),
        ...(method !== "GET" && { "idempotency-key": crypto.randomUUID() }),
      },
      ...(body && { payload: body }),
    });
    // A code works only in the browser that asked for it.
    for (const { name, value } of response.cookies) if (name !== SESSION_COOKIE) jar.set(name, value);
    const json = String(response.headers["content-type"]).includes("json");
    const session = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(String(response.headers["set-cookie"]))?.[1];
    return { status: response.statusCode, body: json ? response.json() : undefined, session };
  };
  return {
    get: (path: string) => call("GET", path),
    post: (path: string, body: object = {}) => call("POST", path, body),
    delete: (path: string) => call("DELETE", path),
  };
}
type Client = ReturnType<typeof client>;

/** A new session by a code, which also makes the account the first time. */
async function byCode(phone: string) {
  const visitor = client();
  await visitor.post("/auth/codes", { contact: phone });
  const code = /^\d{6}/.exec(lastText(phone) ?? "")![0];
  const reply = await visitor.post("/auth/sessions", { contact: phone, code, name: "Person", adult: true });
  expect(reply.status, JSON.stringify(reply.body)).toBe(201);
  return { ...client(reply.session), id: reply.body.id as string, phone };
}

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();
/** The few shapes of CBOR a passkey needs. */
const bytes = (data: Buffer) =>
  Buffer.concat([data.length < 24 ? Buffer.from([0x40 + data.length]) : Buffer.from([0x58, data.length]), data]);
const text = (value: string) => Buffer.concat([Buffer.from([0x60 + value.length]), Buffer.from(value)]);

/** A passkey kept in memory, answering as a phone or computer would. */
function authenticator() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const id = randomBytes(16);
  const rp = sha256(new URL(env.SITE_URL).hostname);
  const said = (type: string, challenge: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: env.SITE_URL, crossOrigin: false }));
  const answer = (response: object) => ({
    id: id.toString("base64url"),
    rawId: id.toString("base64url"),
    type: "public-key",
    clientExtensionResults: {},
    response,
  });
  return {
    id: id.toString("base64url"),
    register(challenge: string) {
      const key = Buffer.concat([
        Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]),
        bytes(Buffer.from(jwk.x!, "base64url")),
        Buffer.from([0x22]),
        bytes(Buffer.from(jwk.y!, "base64url")),
      ]);
      const data = Buffer.concat([rp, Buffer.from([0x45]), Buffer.alloc(4 + 16), Buffer.from([0, id.length]), id, key]);
      const attestation = Buffer.concat([
        Buffer.from([0xa3]),
        text("fmt"),
        text("none"),
        text("attStmt"),
        Buffer.from([0xa0]),
        text("authData"),
        bytes(data),
      ]);
      return answer({
        clientDataJSON: said("webauthn.create", challenge).toString("base64url"),
        attestationObject: attestation.toString("base64url"),
      });
    },
    signIn(challenge: string) {
      const data = Buffer.concat([rp, Buffer.from([0x05, 0, 0, 0, 1])]);
      const client = said("webauthn.get", challenge);
      return answer({
        clientDataJSON: client.toString("base64url"),
        authenticatorData: data.toString("base64url"),
        signature: sign("sha256", Buffer.concat([data, sha256(client)]), privateKey).toString("base64url"),
      });
    },
  };
}

async function add(person: Client, key = authenticator()) {
  const asked = await person.post("/auth/passkeys/new");
  expect(asked.status, JSON.stringify(asked.body)).toBe(200);
  return person.post("/auth/passkeys", { name: "Key", answer: key.register(asked.body.challenge) });
}

/** The road of a new staff member: a code, the first passkey, a sign-in with it, the second. */
async function twoPasskeys(phone: string) {
  const byText = await byCode(phone);
  const first = authenticator();
  expect((await add(byText, first)).status).toBe(201);
  const visitor = client();
  const question = await visitor.post("/auth/passkey-sessions/new");
  const reply = await visitor.post("/auth/passkey-sessions", first.signIn(question.body.challenge));
  expect(reply.status, JSON.stringify(reply.body)).toBe(201);
  const keyed = { ...client(reply.session), id: byText.id, phone };
  const second = authenticator();
  expect((await add(keyed, second)).status).toBe(201);
  return { ...keyed, keys: [first, second] };
}

const WHY = "Decided by the team";
const rolesOf = async (id: string) =>
  (await owner.query("select role::text from account_role where account_id = $1 order by 1", [id])).rows.map(
    (row) => row.role,
  );

test("from an empty database to a team, a removed role and a lost passkey", { timeout: 120_000 }, async () => {
  const phones = ["+919800000001", "+919800000002", "+919800000003", "+919800000004"] as const;
  for (const phone of phones) await byCode(phone);
  expect(await manage("admin", phones[0])).toContain("now an administrator");
  expect(await manage("admin", phones[1])).toContain("now an administrator");
  expect(await manage("admin", phones[2])).toContain("Nothing changed");

  expect((await (await byCode(phones[0])).get("/staff/queues")).body.code).toBe("PASSKEY_NEEDED");
  const one = await twoPasskeys(phones[0]);
  const two = await twoPasskeys(phones[1]);
  const third = await byCode(phones[2]);

  const give = async (accountId: string, role: string) => {
    const asked = await one.post("/staff/roles", { accountId, role, reason: WHY });
    expect((await one.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" })).body.code).toBe(
      "SECOND_PERSON",
    );
    expect((await two.post(`/staff/approvals/${asked.body.id}`, { decision: "approved" })).status).toBe(200);
  };
  const nobody = await one.post("/staff/roles", { accountId: crypto.randomUUID(), role: "reviewer", reason: WHY });
  expect(nobody.body.code).toBe("NOT_FOUND");
  // An account that is no longer active takes no role.
  const early = await one.post("/staff/roles", { accountId: third.id, role: "reviewer", reason: WHY });
  const standing = (set: string) => t.owner.query(`update account set ${set} where id = $1`, [third.id]);
  for (const [away, back] of [
    ["status = 'restricted'", "status = 'active'"],
    ["delete_after = now() + interval '7 days'", "delete_after = null"],
  ] as const) {
    await standing(away);
    const late = await two.post(`/staff/approvals/${early.body.id}`, { decision: "approved" });
    expect(late.body.code).toBe("WRONG_STEP");
    await standing(back);
  }
  await give(third.id, "reviewer");
  const reviewer = await twoPasskeys(phones[2]);
  expect((await reviewer.get("/staff/queues")).status).toBe(200);
  expect((await reviewer.delete(`/auth/passkeys/${reviewer.keys[0]!.id}`)).body.code).toBe("WRONG_STEP");

  // Both passkeys are lost, so two administrators reset them.
  const reset = await one.post("/staff/passkey-resets", { accountId: reviewer.id, reason: WHY });
  expect(reset.status, JSON.stringify(reset.body)).toBe(200);
  expect((await one.post(`/staff/approvals/${reset.body.id}`, { decision: "approved" })).body.code).toBe(
    "SECOND_PERSON",
  );
  expect((await two.post(`/staff/approvals/${reset.body.id}`, { decision: "approved" })).status).toBe(200);
  expect((await reviewer.get("/me")).status).toBe(401);
  const again = await twoPasskeys(phones[2]);
  expect((await again.get("/staff/queues")).status).toBe(200);

  const removed = await one.post("/staff/roles/remove", { accountId: again.id, role: "reviewer", reason: WHY });
  expect(await rolesOf(again.id)).toContain("reviewer");
  expect((await two.post(`/staff/approvals/${removed.body.id}`, { decision: "approved" })).status).toBe(200);
  expect((await again.get("/me")).status).toBe(401);
  expect(await rolesOf(again.id)).toEqual(["member"]);
  expect((await (await byCode(phones[2])).get("/staff/queues")).body.code).toBe("NOT_ALLOWED");

  const self = await one.post("/staff/roles/remove", { accountId: one.id, role: "admin", reason: WHY });
  expect(self.body.code).toBe("NOT_ALLOWED");
  const last = await one.post("/staff/roles/remove", { accountId: two.id, role: "admin", reason: WHY });
  expect(last.body.code).toBe("LAST_ADMIN");

  const fourth = await byCode(phones[3]);
  await give(fourth.id, "admin");
  const leaving = await one.post("/staff/roles/remove", { accountId: fourth.id, role: "admin", reason: WHY });
  expect(await rolesOf(fourth.id)).toContain("admin");
  expect((await two.post(`/staff/approvals/${leaving.body.id}`, { decision: "approved" })).status).toBe(200);
  expect(await rolesOf(fourth.id)).toEqual(["member"]);
  expect((await fourth.get("/me")).status).toBe(401);
  const { rows } = await owner.query("select count(*)::int as total from audit_event where action = 'role.revoke'");
  expect(rows[0].total).toBe(2);
});

test("passkeys need a fresh check, are kept once and open questions are limited", async () => {
  const person = await byCode("+919800000005");
  const key = authenticator();
  expect((await add(person, key)).status).toBe(201);
  const twice = await add(person, key);
  expect(twice.status).toBe(400);
  expect(twice.body.fields.answer).toContain("already added");

  for (let i = 0; i < 5; i++) expect((await person.post("/auth/passkeys/new")).status).toBe(200);
  expect((await person.post("/auth/passkeys/new")).body.code).toBe("TOO_MANY");

  await owner.query(
    "update session set created_at = now() - interval '6 minutes', fresh_until = null where account_id = $1",
    [person.id],
  );
  expect((await person.post("/auth/passkeys/new")).body.code).toBe("FRESH_CHECK");
  expect((await person.delete(`/auth/passkeys/${key.id}`)).body.code).toBe("FRESH_CHECK");
});
