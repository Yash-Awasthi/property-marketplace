import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { settings } from "../../src/settings.ts";
import { authenticator } from "../authenticator.ts";
import { type Client, type Reply, startTest, type Test } from "../help.ts";

let t: Test;
let person: Client;
let key: ReturnType<typeof authenticator>;

beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

const question = async (who: { post: Client["post"] }, path: string): Promise<string> => {
  const asked = await who.post(path);
  expect(asked.status, JSON.stringify(asked.body)).toBe(200);
  return asked.body.challenge;
};
const toAdd = (who: Client) => question(who, "/auth/passkeys/new");
const toEnter = () => question(t.client(), "/auth/passkey-sessions/new");
const enter = (answer: object, who = t.client()) => who.post("/auth/passkey-sessions", answer);
const add = async (who: Client, passkey = authenticator()) => {
  const reply = await who.post("/auth/passkeys", { name: "Key", answer: passkey.register(await toAdd(who)) });
  expect(reply.status, JSON.stringify(reply.body)).toBe(201);
  return passkey;
};
const one = async (sql: string, id: string) => (await t.owner.query(sql, [id])).rows[0];
const sessions = async (id: string) =>
  (await one("select count(*)::int as total from session where account_id = $1", id)).total as number;

/** Refused, without a session for anyone. */
async function refused(reply: Reply, code: string) {
  expect(reply.body.code).toBe(code);
  expect(String(reply.headers["set-cookie"])).not.toContain(`${SESSION_COOKIE}=`);
}

beforeEach(async () => {
  person = await t.signIn("Asha");
  key = await add(person);
});

test("a passkey signs its owner in, and the session counts as a fresh check", async () => {
  const reply = await enter(key.signIn(await toEnter()));
  expect(reply.status, JSON.stringify(reply.body)).toBe(201);
  expect(reply.body.id).toBe(person.id);
  const cookie = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(String(reply.headers["set-cookie"]))![1]!;
  const keyed = t.client(cookie);
  expect((await keyed.get("/me")).body.id).toBe(person.id);
  expect((await keyed.post("/auth/passkeys/new")).status).toBe(200);
  const [listed] = (await person.get("/auth/passkeys")).body.items;
  expect(listed).toMatchObject({ id: key.id, name: "Key" });
  expect(listed.lastUsedAt).not.toBeNull();
});

test("an answer works once", async () => {
  const answer = key.signIn(await toEnter());
  expect((await enter(answer)).status).toBe(201);
  const before = await sessions(person.id);
  await refused(await enter(answer), "CODE_WRONG");
  expect(await sessions(person.id)).toBe(before);
});

test("the same answer sent ten times at once opens one session", async () => {
  const before = await sessions(person.id);
  const answer = key.signIn(await toEnter());
  const replies = await Promise.all(Array.from({ length: 10 }, () => enter(answer)));
  expect(replies.filter((reply) => reply.status === 201)).toHaveLength(1);
  expect(await sessions(person.id)).toBe(before + 1);
});

test("a question is answered in time or not at all", async () => {
  const late = await toEnter();
  await t.owner.query("update passkey_challenge set expires_at = now() - interval '1 second' where challenge = $1", [
    late,
  ]);
  await refused(await enter(key.signIn(late)), "CODE_WRONG");
  await refused(await enter(key.signIn("a-question-nobody-asked")), "CODE_WRONG");
});

test.each([
  ["made for another site's address", { origin: "https://bhumi-marketplace.example" }],
  ["made for another site's name", { site: "bhumi-marketplace.example" }],
  ["given without a finger, a face or a code", { verified: false }],
  ["that answers another kind of question", { type: "webauthn.create" }],
])("an answer %s is refused", async (_, twist) => {
  await refused(await enter(key.signIn(await toEnter(), twist)), "CODE_WRONG");
  const other = authenticator();
  const wrong = "type" in twist ? { type: "webauthn.get" } : twist;
  const reply = await person.post("/auth/passkeys", {
    name: "Key",
    answer: other.register(await toAdd(person), wrong),
  });
  expect(reply.body.code).toBe("CODE_WRONG");
  expect((await person.get("/auth/passkeys")).body.items).toHaveLength(1);
});

test("another key cannot sign in under the name of a known one", async () => {
  const forger = authenticator();
  const answer = { ...forger.signIn(await toEnter()), id: key.id, rawId: key.id };
  await refused(await enter(answer), "CODE_WRONG");
});

test("a changed answer is refused", async () => {
  const answer = key.signIn(await toEnter());
  const { signature, authenticatorData } = answer.response as Record<string, string>;
  const flipped = Buffer.from(signature!, "base64url");
  flipped[flipped.length - 1]! ^= 1;
  await refused(
    await enter({ ...answer, response: { ...answer.response, signature: flipped.toString("base64url") } }),
    "CODE_WRONG",
  );
  const again = key.signIn(await toEnter());
  await refused(await enter({ ...again, response: { ...again.response, authenticatorData } }), "CODE_WRONG");
});

test("a copy of a passkey is noticed by its counter", async () => {
  expect((await enter(key.signIn(await toEnter(), { count: 9 }))).status).toBe(201);
  for (const count of [9, 3, 0]) await refused(await enter(key.signIn(await toEnter(), { count })), "CODE_WRONG");
  expect((await enter(key.signIn(await toEnter(), { count: 10 }))).status).toBe(201);
});

test("a removed passkey no longer works, and the browser is told so", async () => {
  expect((await person.delete(`/auth/passkeys/${key.id}`)).status).toBe(204);
  await refused(await enter(key.signIn(await toEnter())), "PASSKEY_UNKNOWN");
  expect((await person.delete(`/auth/passkeys/${key.id}`)).body.code).toBe("NOT_FOUND");
});

test("a passkey of another person can be neither listed nor removed", async () => {
  const other = await t.signIn("Ravi");
  expect((await other.get("/auth/passkeys")).body.items).toEqual([]);
  expect((await other.delete(`/auth/passkeys/${key.id}`)).body.code).toBe("NOT_FOUND");
  expect((await enter(key.signIn(await toEnter()))).status).toBe(201);
});

test("a passkey is kept only for the person who was asked", async () => {
  const other = await t.signIn("Ravi");
  const theirs = authenticator().register(await toAdd(other));
  expect((await person.post("/auth/passkeys", { name: "Key", answer: theirs })).body.code).toBe("CODE_WRONG");
  // Nor with the question of a sign-in, which belongs to nobody.
  const nobody = authenticator().register(await toEnter());
  expect((await person.post("/auth/passkeys", { name: "Key", answer: nobody })).body.code).toBe("CODE_WRONG");
  expect((await person.get("/auth/passkeys")).body.items).toHaveLength(1);
});

test("a question for one use does not serve another", async () => {
  await refused(await enter(key.signIn(await question(person, "/auth/fresh/passkey/new"))), "CODE_WRONG");
  const reply = await person.post("/auth/fresh/passkey", key.signIn(await toEnter()));
  expect(reply.body.code).toBe("CODE_WRONG");
});

const stale = (id: string) =>
  t.owner.query(
    "update session set created_at = now() - interval '6 minutes', fresh_until = null where account_id = $1",
    [id],
  );

test("a passkey also gives the fresh check that a risky change asks for", async () => {
  await stale(person.id);
  expect((await person.post("/auth/passkeys/new")).body.code).toBe("FRESH_CHECK");
  const asked = await person.post("/auth/fresh/passkey/new");
  expect(asked.body.allowCredentials).toEqual([expect.objectContaining({ id: key.id })]);
  expect((await person.post("/auth/fresh/passkey", key.signIn(asked.body.challenge))).status).toBe(204);
  expect((await person.post("/auth/passkeys/new")).status).toBe(200);
});

test("the fresh check takes only a passkey of the person asked", async () => {
  const other = await t.signIn("Ravi");
  expect((await other.post("/auth/fresh/passkey/new")).body.code).toBe("NOT_FOUND");
  const theirs = await add(other);
  await stale(person.id);
  const ask = () => question(person, "/auth/fresh/passkey/new");
  for (const answer of [theirs.signIn(await ask()), key.signIn(await ask(), { origin: "https://other.example" })]) {
    expect((await person.post("/auth/fresh/passkey", answer)).body.code).toBe("CODE_WRONG");
  }
  const unknown = authenticator().signIn(await ask());
  expect((await person.post("/auth/fresh/passkey", unknown)).body.code).toBe("PASSKEY_UNKNOWN");
  expect((await person.post("/auth/passkeys/new")).body.code).toBe("FRESH_CHECK");
});

test("somebody whose account is closed to them cannot enter with a passkey either", async () => {
  await t.owner.query("update account set status = 'suspended' where id = $1", [person.id]);
  const reply = await enter(key.signIn(await toEnter()));
  const byCode = t.client();
  await byCode.post("/auth/codes", { contact: person.phone });
  const same = await byCode.post("/auth/sessions", {
    contact: person.phone,
    code: t.codeFor(person.phone),
    name: "Asha",
    adult: true,
    language: "en",
  });
  expect(reply.status).toBe(same.status);
  expect(reply.body.code).toBe(same.body.code);
});

test.each([
  ["no base64", "%%%"],
  ["no JSON", Buffer.from("hello").toString("base64url")],
  ["JSON without a question", Buffer.from("{}").toString("base64url")],
  ["a question that is no text", Buffer.from('{"challenge":{"a":1}}').toString("base64url")],
  ["a question the database cannot keep", Buffer.from('{"challenge":"\\u0000"}').toString("base64url")],
  ["nothing", ""],
])("an answer whose words are %s is a wrong request, not a fault", async (_, clientDataJSON) => {
  const answer = { id: key.id, response: { clientDataJSON } };
  for (const reply of [
    await enter(answer),
    await person.post("/auth/fresh/passkey", answer),
    await person.post("/auth/passkeys", { name: "Key", answer }),
  ]) {
    expect(reply.status).toBe(400);
  }
});

test("questions before sign-in are limited by address", async () => {
  const visitor = t.client();
  for (let asked = 0; asked < settings.codes.perAddress * 5; asked++) {
    expect((await visitor.post("/auth/passkey-sessions/new")).status).toBe(200);
  }
  expect((await visitor.post("/auth/passkey-sessions/new")).body.code).toBe("TOO_MANY");
  expect((await t.client().post("/auth/passkey-sessions/new")).status).toBe(200);
});

test("the question names this site and asks for the owner's finger, face or code", async () => {
  const options = (await person.post("/auth/passkeys/new")).body;
  expect(options.rp.id).toBe(new URL(env.SITE_URL).hostname);
  expect(options.authenticatorSelection).toMatchObject({ userVerification: "required", residentKey: "required" });
  expect(options.excludeCredentials).toEqual([expect.objectContaining({ id: key.id })]);
  const entering = (await t.client().post("/auth/passkey-sessions/new")).body;
  expect(entering).toMatchObject({ rpId: new URL(env.SITE_URL).hostname, userVerification: "required" });
  expect(entering.allowCredentials ?? []).toEqual([]);
});
