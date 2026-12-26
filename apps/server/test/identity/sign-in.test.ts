import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../../src/clock.ts";
import { decrypt, encrypt, keyedHash } from "../../src/crypto.ts";
import { SESSION_COOKIE } from "../../src/http.ts";
import { measureSystem } from "../../src/metrics.ts";
import { lastText } from "../../src/sms.ts";
import { newPhone, startTest, type Test } from "../help.ts";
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

const eventsOf = async (id: string) =>
  (
    await t.owner.query("select kind, address, device, details from security_event where account_id = $1 order by id", [
      id,
    ])
  ).rows;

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

/** What the browser does with a small task. */
function solve({ salt, bits, ends, signature }: { salt: string; bits: number; ends: string; signature: string }) {
  for (let n = 0; ; n++) {
    const hash = createHash("sha256").update(`${salt}:${n}`).digest();
    if (hash.readUInt32BE(0) < 2 ** (32 - bits)) return { "small-task": `${salt}.${n}.${ends}.${signature}` };
  }
}

test("many requests for a code cost work and are never refused", async () => {
  const contact = newPhone();
  const visitor = t.client();
  for (let i = 0; i < 5; i++) expect((await visitor.post("/auth/codes", { contact })).status).toBe(202);
  const asked = await visitor.post("/auth/codes", { contact });
  expect(asked).toMatchObject({ status: 429, body: { code: "SMALL_TASK", task: { bits: 17 } } });
  const wrong = { "small-task": `${asked.body.task.salt}.0.${asked.body.task.ends}.${asked.body.task.signature}` };
  expect((await visitor.post("/auth/codes", { contact }, wrong)).body.task.bits).toBe(18);

  const answer = solve(asked.body.task);
  // Good for this number and this browser only, and only once.
  expect((await visitor.post("/auth/codes", { contact: newPhone() }, answer)).status).toBe(202);
  expect((await visitor.post("/auth/codes", { contact }, answer)).status).toBe(202);
  expect((await visitor.post("/auth/codes", { contact }, answer)).body.code).toBe("SMALL_TASK");
}, 40_000);

test("the owner signs in while an attacker works on the same number", async () => {
  const owner = await t.signIn("Owner");
  const attacker = t.client();
  const mine = t.client();
  for (let i = 0; i < 5; i++) await attacker.post("/auth/codes", { contact: owner.phone });

  const asked = await mine.post("/auth/codes", { contact: owner.phone });
  expect(asked.body.code).toBe("SMALL_TASK");
  expect((await mine.post("/auth/codes", { contact: owner.phone }, solve(asked.body.task))).status).toBe(202);
  const code = t.codeFor(owner.phone);

  // Neither wrong tries nor new codes of another browser touch the code of the owner.
  await Promise.all(
    Array.from({ length: 8 }, () => attacker.post("/auth/sessions", { contact: owner.phone, code: "000000" })),
  );
  expect((await attacker.post("/auth/sessions", { contact: owner.phone, code })).body.code).toBe("CODE_WRONG");
  expect((await mine.post("/auth/sessions", { contact: owner.phone, code })).body.id).toBe(owner.id);
}, 40_000);

test("sixty people behind one address sign in", async () => {
  const people = [];
  for (let i = 0; i < 60; i++) people.push(await t.signIn("Neighbour"));
  const address = "100.64.0.1";
  for (const { phone, id } of people) {
    const visitor = t.client(undefined, address);
    expect((await visitor.post("/auth/codes", { contact: phone })).status).toBe(202);
    const reply = await visitor.post("/auth/sessions", { contact: phone, code: t.codeFor(phone) });
    expect(reply.body.id).toBe(id);
  }
}, 120_000);

test("after many new numbers from one address everybody there gets a task, so it tells nothing about a number", async () => {
  const known = await t.signIn("Known here");
  const address = "100.64.0.2";
  for (let i = 0; i < 20; i++) {
    expect((await t.client(undefined, address).post("/auth/codes", { contact: newPhone() })).status).toBe(202);
  }
  // The twenty-first new number starts it.
  expect((await t.client(undefined, address).post("/auth/codes", { contact: newPhone() })).body.code).toBe(
    "SMALL_TASK",
  );
  const asked = await t.client(undefined, address).post("/auth/codes", { contact: known.phone });
  expect(asked.body.code).toBe("SMALL_TASK");
});

test("tries at the same moment are all refused in the normal way", async () => {
  const contact = newPhone();
  const visitor = t.client();
  await visitor.post("/auth/codes", { contact });
  const wrong = t.codeFor(contact) === "000000" ? "000001" : "000000";
  const replies = await Promise.all(
    Array.from({ length: 12 }, () => visitor.post("/auth/sessions", { contact, code: wrong })),
  );
  expect(replies.map((reply) => reply.body.code)).toEqual(Array(12).fill("CODE_WRONG"));
});

test("the total of a day stops text messages, and the person on call is told", async () => {
  const day = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const { rows } = await t.owner.query(
    `insert into rate_limit (bucket, hits, resets_at) values ($1, 100000, now() + interval '1 day')
     on conflict (bucket) do update set hits = rate_limit.hits + 100000 returning hits`,
    [`sms:code:${day}`],
  );
  try {
    expect((await t.client().post("/auth/codes", { contact: newPhone() })).body.code).toBe("NO_SMS");
    expect((await t.client().post("/auth/codes", { contact: "someone@example.in" })).status).toBe(202);
    expect((await measureSystem(t.db)).smsCodesToday).toBeGreaterThanOrEqual(rows[0].hits);
  } finally {
    await t.owner.query("update rate_limit set hits = hits - 100000 where bucket = $1", [`sms:code:${day}`]);
  }
});

test("one number gets ten codes a day from new browsers, and its own browser is not counted", async () => {
  const owner = t.client();
  const phone = newPhone();
  await owner.post("/auth/codes", { contact: phone });
  await owner.post("/auth/sessions", { contact: phone, code: t.codeFor(phone), name: "Ten", adult: true });
  await t.owner.query("delete from rate_limit where bucket like 'code:%'");

  // Each new browser after the first five does the small task.
  const ask = async (visitor = t.client()) => {
    const first = await visitor.post("/auth/codes", { contact: phone });
    if (first.body.code !== "SMALL_TASK") return first;
    return visitor.post("/auth/codes", { contact: phone }, solve(first.body.task));
  };
  for (let i = 0; i < 10; i++) expect((await ask()).status).toBe(202);
  expect((await ask()).body.code).toBe("TOO_MANY");
  expect((await ask(owner)).status).toBe(202);
}, 60_000);

test("a code is written in the language of the page", async () => {
  const contact = newPhone();
  await t.client().post("/auth/codes", { contact }, { "accept-language": "hi" });
  expect(lastText(contact)).toContain("साइन-इन कोड");
});

test("a banned person comes in only to appeal", async () => {
  const person = await t.signIn("Banned");
  await t.owner.query("update account set status = 'suspended' where id = $1", [person.id]);
  const visitor = t.client();
  await visitor.post("/auth/codes", { contact: person.phone });
  const entered = await visitor.post("/auth/sessions", { contact: person.phone, code: t.codeFor(person.phone) });
  expect(entered).toMatchObject({ status: 201, body: { appealOnly: true, noticeNeeded: false } });
  const back = await t.signIn("Banned", person.phone);
  expect((await back.get("/me/data")).status).toBe(200);
  expect((await back.post("/offers", {})).body.code).toBe("APPEAL_ONLY");

  // A lifted ban ends that session. It never becomes a full one.
  await t.owner.query("update account set status = 'active' where id = $1", [person.id]);
  expect((await back.get("/me")).body.code).toBe("SIGN_IN");
});

test("a fresh check needs a code sent to the person, and no other code will do", async () => {
  const person = await t.signIn("Careful");
  const old = "update session set created_at = now() - interval '1 hour' where account_id = $1";
  await t.owner.query(old, [person.id]);
  const change = () => person.post("/auth/passkeys/new");
  expect((await change()).body.code).toBe("FRESH_CHECK");

  const sent = await person.post("/auth/fresh/codes");
  expect(sent.body.sentTo).toBe(`******${person.phone.slice(-4)}`);
  const code = t.codeFor(person.phone);
  const wrong = code === "000000" ? "000001" : "000000";
  expect((await person.post("/auth/fresh", { code: wrong })).body.code).toBe("CODE_WRONG");
  // The code confirms this session. It does not open another one.
  expect((await person.post("/auth/sessions", { contact: person.phone, code })).body.code).toBe("CODE_WRONG");
  expect((await person.post("/auth/fresh", { code })).status).toBe(204);
  expect((await change()).status).toBe(200);
  expect((await person.post("/auth/fresh", { code })).body.code).toBe("CODE_WRONG");

  await t.owner.query("update session set fresh_until = now() - interval '1 minute' where account_id = $1", [
    person.id,
  ]);
  expect((await change()).body.code).toBe("FRESH_CHECK");
});

test("a new version of the privacy notice is asked about once, in the language of the page", async () => {
  const person = await t.signIn("Reader");
  expect((await person.get("/me")).body.noticeNeeded).toBe(false);
  await t.owner.query(
    `insert into consent (account_id, purpose, notice_version, language, given, recorded_at)
     values ($1, 'service', 'older', 'en', true, now() + interval '1 millisecond')`,
    [person.id],
  );
  expect((await person.get("/me")).body.noticeNeeded).toBe(true);
  await person.post("/me/consents", { purpose: "service", given: true }, { "accept-language": "hi" });
  expect((await person.get("/me")).body.noticeNeeded).toBe(false);
  const { rows } = await t.owner.query(
    "select notice_version, language from consent where account_id = $1 order by recorded_at desc limit 1",
    [person.id],
  );
  expect(rows[0]).toMatchObject({ language: "hi" });
  expect(rows[0].notice_version).not.toBe("older");
});

test("signing out clears the cookie with the attributes it was set with", async () => {
  const person = await t.signIn("Leaves");
  const { headers } = await person.delete("/auth/sessions/current");
  const cleared = [headers["set-cookie"]].flat().find((value) => String(value).startsWith(`${SESSION_COOKIE}=;`));
  expect(cleared).toMatch(/Path=\/.*HttpOnly.*SameSite=Lax/);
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

test("a browser without the mark of the account is announced, a known one is not", async () => {
  const phone = newPhone();
  await t.signIn("Devices", phone);
  const again = await t.signIn("Devices", phone, { "user-agent": "Another phone" });
  const announced = async () =>
    (await again.get("/me/notifications")).body.items.map((item: { template: string }) => item.template);
  expect(await announced()).toEqual(["new_sign_in"]);
  const comesBack = async () => {
    await t.owner.query("delete from rate_limit");
    await again.post("/auth/codes", { contact: phone });
    expect((await again.post("/auth/sessions", { contact: phone, code: t.codeFor(phone) })).status).toBe(201);
    return (await announced()).length;
  };
  // The test keeps the marks of a browser from its second request on.
  expect(await comesBack()).toBe(2);
  expect(await comesBack()).toBe(2);
  // What a change of the phone number does. The mark of the earlier number counts no more.
  await t.owner.query("update account set browser_epoch = browser_epoch + 1 where id = $1", [again.id]);
  expect(await comesBack()).toBe(3);
  expect(await comesBack()).toBe(3);
});

test("another site cannot act for a signed-in person", async () => {
  const person = await t.signIn("Target");
  const reply = await person.patch("/me", { name: "Changed" }, { origin: "https://evil.example" });
  expect(reply).toMatchObject({ status: 403, body: { code: "WRONG_ORIGIN" } });
  expect((await person.get("/me")).body.name).toBe("Target");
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

test("sign-ins, wrong codes and refused staff access leave events without secrets", async () => {
  const phone = newPhone();
  const person = await t.signIn("Watched", phone);
  const odd = t.client();
  await odd.post("/auth/codes", { contact: phone });
  await odd.post("/auth/sessions", { contact: phone, code: "000000" }, { "user-agent": "Odd browser" });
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

test("two browsers that sign up with one number at once get one account", async () => {
  for (let i = 0; i < 5; i++) {
    const contact = newPhone();
    const asked = [];
    for (const visitor of [t.client(), t.client()]) {
      await visitor.post("/auth/codes", { contact });
      asked.push({ visitor, body: { contact, code: t.codeFor(contact), name: "Asha", adult: true } });
    }
    const replies = await Promise.all(asked.map(({ visitor, body }) => visitor.post("/auth/sessions", body)));
    expect(replies.map((reply) => reply.status)).toEqual([201, 201]);
    expect(replies[0]!.body.id).toBe(replies[1]!.body.id);
  }
});
