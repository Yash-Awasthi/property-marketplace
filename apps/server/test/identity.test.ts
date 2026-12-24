import { afterAll, beforeAll, expect, test } from "vitest";
import { decrypt, encrypt, keyedHash } from "../src/crypto.ts";
import { newPhone, startTest, type Test } from "./help.ts";

let t: Test;
beforeAll(async () => {
  t = await startTest();
});
afterAll(() => t.stop());

test("a correct code signs in once and a used code is refused", async () => {
  const phone = newPhone();
  const visitor = t.client();
  await visitor.post("/auth/codes", { contact: phone });
  const code = t.codeFor(phone);

  const incomplete = await visitor.post("/auth/sessions", { contact: phone, code });
  expect(incomplete).toMatchObject({ status: 422, body: { code: "DETAILS_NEEDED" } });
  const underage = await visitor.post("/auth/sessions", { contact: phone, code, name: "Asha", adult: false });
  expect(underage.body.code).toBe("DETAILS_NEEDED");

  const both = await Promise.all([
    visitor.post("/auth/sessions", { contact: phone, code, name: "Asha", adult: true }),
    visitor.post("/auth/sessions", { contact: phone, code, name: "Asha", adult: true }),
  ]);
  expect(both.map((reply) => reply.status).filter((status) => status === 201)).toHaveLength(1);
  const again = await visitor.post("/auth/sessions", { contact: phone, code, name: "Asha", adult: true });
  expect(again).toMatchObject({ status: 422, body: { code: "CODE_WRONG" } });
});

test("five wrong tries stop a code from working", async () => {
  const phone = newPhone();
  const visitor = t.client();
  await visitor.post("/auth/codes", { contact: phone });
  const code = t.codeFor(phone);
  const wrong = code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) await visitor.post("/auth/sessions", { contact: phone, code: wrong });
  const reply = await visitor.post("/auth/sessions", { contact: phone, code, name: "Asha", adult: true });
  expect(reply.body.code).toBe("CODE_WRONG");
});

test("an old code is refused", async () => {
  const phone = newPhone();
  const visitor = t.client();
  await visitor.post("/auth/codes", { contact: phone });
  await t.owner.query(
    "update sign_in_code set created_at = now() - interval '6 minutes', expires_at = now() - interval '1 minute' where contact_hash = $1",
    [keyedHash(phone)],
  );
  const reply = await visitor.post("/auth/sessions", {
    contact: phone,
    code: t.codeFor(phone),
    name: "A",
    adult: true,
  });
  expect(reply.body.code).toBe("CODE_WRONG");
});

test("the sixth code request in an hour is refused with the waiting time", async () => {
  const phone = newPhone();
  for (let i = 0; i < 5; i++) expect((await t.client().post("/auth/codes", { contact: phone })).status).toBe(202);
  const refused = await t.client().post("/auth/codes", { contact: phone });
  expect(refused.status).toBe(429);
  expect(Number(refused.headers["retry-after"])).toBeGreaterThan(3000);
});

test("known and unknown numbers get the same reply", async () => {
  const known = await t.signIn("Known");
  const a = await t.client().post("/auth/codes", { contact: known.phone });
  const b = await t.client().post("/auth/codes", { contact: newPhone() });
  expect(a.body).toEqual(b.body);
  expect(a.status).toBe(b.status);
});

test("the same number written differently is one account", async () => {
  const first = await t.signIn("Ravi");
  const local = first.phone.slice(3);
  for (const contact of [`0${local}`, `91${local}`, `${local.slice(0, 5)} ${local.slice(5)}`, `+91-${local}`]) {
    await t.owner.query("delete from rate_limit");
    const visitor = t.client();
    await visitor.post("/auth/codes", { contact });
    const reply = await visitor.post("/auth/sessions", { contact, code: t.codeFor(first.phone) });
    expect(reply.body.id).toBe(first.id);
  }
  expect((await t.client().post("/auth/codes", { contact: "12345" })).body.fields).toHaveProperty("contact");
});

test("the number is stored only as a keyed hash and as encrypted text", async () => {
  const person = await t.signIn("Private");
  const { rows } = await t.owner.query("select * from account where id = $1", [person.id]);
  expect(JSON.stringify(rows)).not.toContain(person.phone);
  expect(decrypt(rows[0].phone_encrypted)).toBe(person.phone);
  const changed = encrypt("text");
  changed[changed.length - 1]! ^= 1;
  expect(() => decrypt(changed)).toThrow();
});

test("a session ended elsewhere stops working at once", async () => {
  const phone = newPhone();
  const first = await t.signIn("Two devices", phone);
  const second = await t.signIn("Two devices", phone);
  const { items } = (await second.get("/auth/sessions")).body;
  expect(items).toHaveLength(2);
  const other = items.find((item: { current: boolean }) => !item.current);
  expect((await second.delete(`/auth/sessions/${other.id}`)).status).toBe(204);
  expect((await first.get("/me")).body.code).toBe("SIGN_IN");
  expect((await second.get("/me")).status).toBe(200);
});

test("nobody can end another person's session", async () => {
  const [a, b] = await Promise.all([t.signIn("A"), t.signIn("B")]);
  const { items } = (await a.get("/auth/sessions")).body;
  expect((await b.delete(`/auth/sessions/${items[0].id}`)).status).toBe(404);
  expect((await a.get("/me")).status).toBe(200);
});

test("a new device is announced to an existing account", async () => {
  const phone = newPhone();
  await t.signIn("Devices", phone);
  const again = await t.signIn("Devices", phone);
  const { items } = (await again.get("/me/notifications")).body;
  expect(items.map((item: { template: string }) => item.template)).toEqual(["new_sign_in"]);
});

test("another site cannot act for a signed-in person", async () => {
  const person = await t.signIn("Target");
  const reply = await person.patch("/me", { name: "Changed" }, { origin: "https://evil.example" });
  expect(reply).toMatchObject({ status: 403, body: { code: "WRONG_ORIGIN" } });
  expect((await person.get("/me")).body.name).toBe("Target");
});

test("refusing marketing leaves the account working, and each choice is recorded", async () => {
  const person = await t.signIn("Consent");
  await person.post("/me/consents", { purpose: "marketing", given: true });
  await person.post("/me/consents", { purpose: "marketing", given: false });
  const { items } = (await person.get("/me/consents")).body;
  expect(items.find((item: { purpose: string }) => item.purpose === "marketing").given).toBe(false);
  expect(items.find((item: { purpose: string }) => item.purpose === "service").given).toBe(true);
  const { rowCount } = await t.owner.query("select 1 from consent where account_id = $1", [person.id]);
  expect(rowCount).toBe(3);
});

test("repeating a request with the same key changes nothing twice", async () => {
  const person = await t.signIn("Retry");
  const headers = { "idempotency-key": crypto.randomUUID() };
  const body = { kind: "download" };
  const replies = await Promise.all([1, 2, 3].map(() => person.post("/me/data-requests", body, headers)));
  expect(new Set(replies.map((reply) => reply.body.id)).size).toBe(1);
  const reused = await person.post("/me/data-requests", { kind: "correct" }, headers);
  expect(reused.body.code).toBe("KEY_REUSED");
});

test("security notices cannot be switched off", async () => {
  const person = await t.signIn("Notices");
  const off = await person.put("/me/notification-choices", {
    choices: [{ topic: "security", channel: "site", enabled: false }],
  });
  expect(off.status).toBe(400);
  const sms = await person.put("/me/notification-choices", {
    choices: [{ topic: "messages", channel: "browser", enabled: false }],
  });
  expect(sms.body.topics.messages).toEqual(["site"]);
});

test("deleting an account signs it out, and the person can download first", async () => {
  const person = await t.signIn("Leaving");
  const copy = await person.get("/me/data");
  expect(copy.body.account.phone).toBe(person.phone);
  expect((await person.post("/me/data-requests", { kind: "delete" })).status).toBe(201);
  expect((await person.get("/me")).status).toBe(401);
});

test("messages follow the person's language", async () => {
  const reply = await t.client().get("/me", { "accept-language": "hi-IN" });
  expect(reply.body.message).toBe("पहले साइन इन करें।");
});

test("unknown addresses and broken requests get plain errors", async () => {
  expect((await t.client().get("/nothing")).body.code).toBe("NOT_FOUND");
  const broken = await t.client().post("/auth/codes", "{", { "content-type": "application/json" });
  expect(broken.body.code).toBe("BAD_REQUEST");
  expect(broken.body.requestId).toBeTruthy();
});
