import { afterAll, beforeAll, expect, test } from "vitest";
import * as clock from "../../src/clock.ts";
import { lastText } from "../../src/sms.ts";
import { type Client, newPhone, startTest, type Test } from "../help.ts";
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

const newEmail = () => `${crypto.randomUUID()}@example.com`;
const stopToken = (to: string) => /stop-change\/(\S+)/.exec(lastText(to) ?? "")![1]!;

/** Asks for the change and gives the code that reached the new contact. */
async function add(who: Client, contact: string) {
  const asked = await who.post("/me/contacts", { contact });
  expect(asked.status).toBe(202);
  const reply = await who.post(`/me/contacts/changes/${asked.body.id}`, { code: t.codeFor(contact) });
  return { id: asked.body.id as string, reply };
}

const waitOver = async (id: string) => {
  await t.owner.query("update contact_change set waiting_until = now() - interval '1 minute' where id = $1", [id]);
  await clock.finishContactChanges(make.worker);
};

async function signInWith(contact: string) {
  const visitor = t.client();
  await visitor.post("/auth/codes", { contact });
  return visitor.post("/auth/sessions", { contact, code: t.codeFor(contact), name: "New person", adult: true });
}

const aged = (id: string) =>
  t.owner.query("update session set created_at = now() - interval '1 hour', fresh_until = null where account_id = $1", [
    id,
  ]);

test("a second contact waits 72 hours, is told to the old one, and then signs in like the first", async () => {
  const person = await t.signIn("Asha");
  const email = newEmail();
  const { id, reply } = await add(person, email);
  expect(reply.status).toBe(200);
  expect(Date.parse(reply.body.waitingUntil) - Date.now()).toBeGreaterThan(71 * 3_600_000);
  expect(lastText(person.phone)).toContain("/en/stop-change/");

  const waiting = await person.get("/me");
  expect(waiting.body.contacts).toEqual([
    { kind: "phone", shown: `******${person.phone.slice(-4)}`, change: null },
    { kind: "email", shown: "", change: expect.objectContaining({ id }) },
  ]);
  await clock.finishContactChanges(make.worker);
  expect((await person.get("/me")).body.contacts[1].shown).toBe("");

  await waitOver(id);
  expect((await person.get("/me")).body.contacts[1]).toMatchObject({ kind: "email", change: null });
  const { rows } = await t.owner.query("select browser_epoch from account where id = $1", [person.id]);
  expect(rows[0].browser_epoch).toBe(1);
  expect((await signInWith(email)).body.id).toBe(person.id);
  expect((await signInWith(person.phone)).body.id).toBe(person.id);
});

test("a change that was saved and not told is told by the clock, and is not valid before", async () => {
  const person = await t.signIn("Crash");
  const next = newPhone();
  const { id } = await add(person, next);
  const first = stopToken(person.phone);
  const shown = async () => (await person.get("/me")).body.contacts[0].shown;
  await t.owner.query("update contact_change set told_at = null, confirmed_at = now() where id = $1", [id]);
  await waitOver(id);
  expect(await shown()).toBe(`******${person.phone.slice(-4)}`);

  await t.owner.query("update contact_change set confirmed_at = now() - interval '2 hours' where id = $1", [id]);
  await waitOver(id);
  expect(stopToken(person.phone)).not.toBe(first);
  expect(await shown()).toBe(`******${person.phone.slice(-4)}`);

  await waitOver(id);
  expect(await shown()).toBe(`******${next.slice(-4)}`);
});

test("two workers at once tell the old contact once", async () => {
  const person = await t.signIn("Told once");
  const { id } = await add(person, newPhone());
  await t.owner.query(
    "update contact_change set told_at = null, tell_tries = 0, confirmed_at = now() - interval '2 hours' where id = $1",
    [id],
  );
  await Promise.all([clock.finishContactChanges(make.worker), clock.finishContactChanges(make.worker)]);
  const { rows } = await t.owner.query(
    "select tell_tries, told_at is not null as told from contact_change where id = $1",
    [id],
  );
  expect(rows).toEqual([{ tell_tries: 1, told: true }]);
});

test("an open session alone cannot change a contact, and the old contact stops a change by its link", async () => {
  const person = await t.signIn("Owner");
  await aged(person.id);
  const thiefs = newPhone();
  expect((await person.post("/me/contacts", { contact: thiefs })).body.code).toBe("FRESH_CHECK");

  await t.owner.query("update session set fresh_until = now() + interval '5 minutes' where account_id = $1", [
    person.id,
  ]);
  const { id, reply } = await add(person, thiefs);
  expect(reply.status).toBe(200);
  expect((await person.post("/me/contacts", { contact: newPhone() })).body.code).toBe("WRONG_STEP");

  const token = stopToken(person.phone);
  expect((await t.client().post("/contact-changes/stop", { token })).status).toBe(204);
  expect((await person.get("/me")).status).toBe(401);
  expect((await t.client().post("/contact-changes/stop", { token })).status).toBe(404);

  await waitOver(id);
  expect((await signInWith(person.phone)).body.id).toBe(person.id);
  expect((await signInWith(thiefs)).body.id).not.toBe(person.id);
});

test("the signed-in person can take a change back", async () => {
  const person = await t.signIn("Ravi");
  const { id } = await add(person, newEmail());
  const other = await t.signIn("Other");
  expect((await other.delete(`/me/contacts/changes/${id}`)).status).toBe(404);
  expect((await person.delete(`/me/contacts/changes/${id}`)).status).toBe(204);
  await waitOver(id);
  expect((await person.get("/me")).body.contacts).toHaveLength(1);
});

test("a number that the phone company gave to a new person opens a new account", async () => {
  const person = await t.signIn("Meena");
  const next = newPhone();
  const { id } = await add(person, next);
  await waitOver(id);
  const newOwner = await signInWith(person.phone);
  expect(newOwner.status).toBe(201);
  expect(newOwner.body.id).not.toBe(person.id);
  expect((await signInWith(next)).body.id).toBe(person.id);
});

test("a wrong code never tells whether the contact has an account, and five stop the code", async () => {
  const holder = await t.signIn("Holder");
  const person = await t.signIn("Asker");
  const asked = await person.post("/me/contacts", { contact: holder.phone });
  expect(asked.status).toBe(202);
  const code = t.codeFor(holder.phone);
  const wrong = code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) {
    const reply = await person.post(`/me/contacts/changes/${asked.body.id}`, { code: wrong });
    expect(reply.body.code).toBe("CODE_WRONG");
  }
  expect((await person.post(`/me/contacts/changes/${asked.body.id}`, { code })).body.code).toBe("CODE_WRONG");
});

test("an empty account that holds the contact can be closed", async () => {
  const empty = await t.signIn("Twice");
  const person = await t.signIn("Real");
  const { id, reply } = await add(person, empty.phone);
  expect(reply).toMatchObject({ status: 409, body: { code: "CONTACT_USED", changeId: id, close: "other" } });

  const closed = await person.post(`/me/contacts/changes/${id}/close-empty`, { close: "other" });
  expect(closed.status).toBe(200);
  expect((await empty.get("/me")).status).toBe(401);
  await waitOver(id);
  expect((await signInWith(empty.phone)).body.id).toBe(person.id);
});

const keepsSomething = (id: string) =>
  t.owner.query("insert into saved_search (account_id, name, filters) values ($1, 'Mine', '{}')", [id]);

test("when the other account is in use, only an empty one of one's own can be closed", async () => {
  const used = await t.signIn("Used");
  await keepsSomething(used.id);
  const person = await t.signIn("Fresh");
  const { id, reply } = await add(person, used.phone);
  expect(reply.body).toMatchObject({ code: "CONTACT_USED", close: "this" });
  expect((await person.post(`/me/contacts/changes/${id}/close-empty`, { close: "other" })).body.code).toBe(
    "WRONG_STEP",
  );
  expect((await person.post(`/me/contacts/changes/${id}/close-empty`, { close: "this" })).status).toBe(200);
  expect((await person.get("/me")).status).toBe(401);
  expect((await used.get("/me")).status).toBe(200);

  const busy = await t.signIn("Busy");
  await keepsSomething(busy.id);
  expect((await add(busy, used.phone)).reply.body).toMatchObject({ code: "CONTACT_USED", close: null });
});

test("an account that leads an office is not empty", async () => {
  const chief = await t.signIn("Chief");
  await make.verify(chief);
  expect((await chief.post("/office", { name: "Lone Homes", kind: "builder" })).status).toBe(201);
  // A check would keep the account by itself.
  await t.owner.query("delete from verification where account_id = $1", [chief.id]);
  await t.owner.query("delete from document where account_id = $1", [chief.id]);
  const person = await t.signIn("Other account");
  const { id, reply } = await add(person, chief.phone);
  expect(reply.body).toMatchObject({ code: "CONTACT_USED", close: "this" });
  expect((await person.post(`/me/contacts/changes/${id}/close-empty`, { close: "other" })).body.code).toBe(
    "WRONG_STEP",
  );
  expect((await chief.get("/me")).status).toBe(200);
});

test.each([
  ["a business", "business (account_id, name, category, about) values ($1, 'Rang', 'painter', 'We paint houses.')"],
  ["a bill", "fee_order (account_id, tax_percent, total_paise) values ($1, 18, 100)"],
  ["a question", "care_request (account_id, kind, topic, subject) values ($1, 'write', 'other', 'Where is my bill?')"],
])("an account with %s is not empty", async (name, row) => {
  const other = await t.signIn(`Has ${name}`);
  await t.owner.query(`insert into ${row}`, [other.id]);
  const person = await t.signIn("Takes over");
  const { id, reply } = await add(person, other.phone);
  expect(reply.body).toMatchObject({ code: "CONTACT_USED", close: "this" });
  expect((await person.post(`/me/contacts/changes/${id}/close-empty`, { close: "other" })).body.code).toBe(
    "WRONG_STEP",
  );
});

test("the contact one already has is not a change", async () => {
  const person = await t.signIn("Same");
  const reply = await person.post("/me/contacts", { contact: person.phone });
  expect(reply.body.problems).toEqual({ contact: { code: "nothing_changed" } });
});

test("an empty change of the profile is refused and names pass the check for public text", async () => {
  const person = await t.signIn("Kiran");
  const empty = await person.patch("/me", {});
  expect(empty).toMatchObject({ status: 400, body: { problems: { profile: { code: "nothing_changed" } } } });
  const number = await person.patch("/me", { name: "Kiran 98765 43210" });
  expect(number.body.problems).toEqual({ name: { code: "contact_in_text" } });
  const nominee = await person.put("/me/nominee", { name: "call 9876543210", relation: "son", contact: newPhone() });
  expect(nominee.body.problems).toEqual({ name: { code: "contact_in_text" } });
});

test("the language of notices is a choice of its own", async () => {
  const person = await t.signIn("Lata");
  expect((await person.patch("/me", { language: "hi" })).body).toMatchObject({
    language: "hi",
    noticeLanguage: "en",
  });
  await person.patch("/me", { noticeLanguage: "hi" });
  await person.patch("/me", { language: "en" });
  expect((await person.get("/me")).body).toMatchObject({ language: "en", noticeLanguage: "hi" });
});

test("the own district is a district, and can be taken back", async () => {
  const person = await t.signIn("Meena");
  const { rows } = await t.owner.query(
    `insert into locality (official_code, kind, state_code, district, name_en, latitude, longitude, radius_km, search_keys)
     values ('own-d', 'district', 'CG', 'Durg', 'Durg District', 21.2, 81.3, 40, 'durg'),
            ('own-l', 'locality', 'CG', 'Durg', 'Durg Nagar', 21.2, 81.3, 5, 'durg nagar') returning id`,
  );
  expect((await person.get("/me")).body.homeDistrictId).toBeNull();
  await person.patch("/me", { homeDistrictId: rows[0].id });
  expect((await person.get("/me")).body.homeDistrictId).toBe(rows[0].id);
  expect((await person.patch("/me", { homeDistrictId: rows[1].id })).status).toBe(400);
  await person.patch("/me", { homeDistrictId: null });
  expect((await person.get("/me")).body.homeDistrictId).toBeNull();
});

test("the own account says where each check stands", async () => {
  const person = await t.signIn("Checks");
  const add = (kind: string, result: string, days: number | null) =>
    t.owner.query(
      `insert into verification (account_id, kind, provider, result, checked_at, expires_at)
       values ($1, $2, 'manual', $3, now(), now() + make_interval(days => $4::int))`,
      [person.id, kind, result, days],
    );
  await add("identity", "passed", 200);
  await add("business", "passed", 10);
  await add("rera_agent", "passed", -1);
  await add("live_video", "pending", null);
  const { body } = await person.get("/me");
  expect(body.checks.map((check: { kind: string; state: string }) => [check.kind, check.state])).toEqual([
    ["business", "ends_soon"],
    ["identity", "passed"],
    ["live_video", "waiting"],
    ["rera_agent", "ended"],
  ]);
  expect(body.status).toBe("active");
});

test("an account that somebody reported is not closed as empty", async () => {
  const reported = await t.signIn("Reported");
  const report = { category: "fraud", subjectType: "account", subjectId: reported.id, description: "Asked for money" };
  expect((await t.client().post("/complaints", report)).status).toBe(201);
  const person = await t.signIn("Has both");
  const { id, reply } = await add(person, reported.phone);
  expect(reply.body).toMatchObject({ code: "CONTACT_USED", close: "this" });
  const closed = await person.post(`/me/contacts/changes/${id}/close-empty`, { close: "other" });
  expect(closed.body.code).toBe("WRONG_STEP");
  expect((await reported.get("/me")).status).toBe(200);
});

test("no account is closed for a change that does not begin", async () => {
  const empty = await t.signIn("Held");
  const person = await t.signIn("Two requests");
  const { id } = await add(person, empty.phone);
  const holding = await t.owner.connect();
  try {
    await holding.query("begin");
    await holding.query("select 1 from account where id = $1 for update", [empty.id]);
    const closing = person.post(`/me/contacts/changes/${id}/close-empty`, { close: "other" });
    await expect
      .poll(async () => (await t.owner.query("select 1 from pg_locks where not granted")).rowCount)
      .toBeGreaterThan(0);
    // Asking for another contact ends the first change, unless its closing goes first.
    const asking = person.post("/me/contacts", { contact: newPhone() });
    await Promise.race([asking, new Promise((done) => setTimeout(done, 1000))]);
    await holding.query("commit");
    const reply = await closing;
    await asking;
    const { rows } = await t.owner.query(
      "select status::text, (select stopped_at from contact_change where id = $2) as stopped from account where id = $1",
      [empty.id, id],
    );
    expect(reply.status).toBe(200);
    expect(rows).toEqual([{ status: "deleted", stopped: null }]);
  } finally {
    holding.release();
  }
});
