import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { endUnansweredReferrals } from "../../src/clock/referrals.ts";
import { encrypt } from "../../src/crypto.ts";
import { lastText } from "../../src/sms.ts";
import { type Client, newPhone, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await t.signIn("Partner admin");
  await t.makeStaff(admin.id, "admin");
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

async function partner(state: string, more: Record<string, unknown> = {}) {
  const phone = newPhone();
  const reply = await admin.post("/staff/professionals", {
    kind: "lawyer",
    name: "A. Verma",
    licence: "CG/1/2010",
    licenceEndsAt: "2099-12-31",
    contact: phone,
    states: [state],
    languages: ["en", "hi"],
    paysUs: false,
    reason: "Licence seen",
    ...more,
  });
  expect(reply.status).toBe(201);
  return { id: reply.body.id as string, phone };
}
const listed = async (state: string) => (await t.client().get(`/professionals?state=${state}`)).body;
const ask = (person: Client, professionalId: string, more: Record<string, unknown> = {}) =>
  person.post("/referrals", { professionalId, understoodPayment: false, consent: true, ...more });
const tokenFor = (phone: string) => /#([\w-]+)$/.exec(lastText(phone) ?? "")![1]!;
const notices = async (accountId: string, template: string) =>
  (
    await t.owner.query("select 1 from notification where account_id = $1 and template = $2 and channel = 'site'", [
      accountId,
      template,
    ])
  ).rowCount;

test("a state without partners says so, and a partner is listed only in the states served", async () => {
  expect(await listed("KA")).toMatchObject({ items: [], available: false });
  const { id } = await partner("MH");
  const there = await listed("MH");
  expect(there).toMatchObject({ available: true, items: [{ id }] });
  expect(there.states).toContain("MH");
  expect(there.items[0]).not.toHaveProperty("contact");
  expect((await listed("KA")).available).toBe(false);
});

test("a partner whose licence ended is not listed and gets no request", async () => {
  const { id, phone } = await partner("GJ", { licenceEndsAt: "2020-01-01" });
  expect((await listed("GJ")).available).toBe(false);
  const person = await t.signIn("Late buyer");
  expect((await ask(person, id)).status).toBe(404);
  expect(lastText(phone)).toBeUndefined();
  await admin.patch(`/staff/professionals/${id}`, { licenceEndsAt: "2099-01-01", reason: "Licence renewed" });
  expect((await listed("GJ")).available).toBe(true);
  expect((await admin.patch(`/staff/professionals/${id}`, { reason: "Nothing at all" })).status).toBe(400);
});

test("a professional who pays us is disclosed before a request is made", async () => {
  const person = await t.signIn("Needs lawyer");
  const { id } = await partner("RJ", { paysUs: true });
  expect((await listed("RJ")).items[0].paysUs).toBe(true);
  expect((await ask(person, id)).body.code).toBe("DISCLOSURE_NEEDED");
  expect((await ask(person, id, { understoodPayment: true })).status).toBe(201);
});

test("a request needs consent, reaches the partner once and gives the contact only after a yes", async () => {
  const person = await t.signIn("Asking buyer");
  const { id, phone } = await partner("PB");
  const refused = await ask(person, id, { consent: false });
  expect(refused.body.problems).toEqual({ consent: { code: "needed" } });
  expect(lastText(phone)).toBeUndefined();

  expect((await ask(person, id)).status).toBe(201);
  expect((await ask(person, id)).body.code).toBe("WRONG_STEP");
  expect(await notices(person.id, "referral_sent")).toBe(1);

  const token = tokenFor(phone);
  const visitor = t.client();
  const seen = (await visitor.post("/referrals/link", { token })).body;
  expect(seen).toMatchObject({ status: "requested", buyer: null, facts: { name: "Asking buyer" } });
  expect(JSON.stringify(seen)).not.toContain(person.phone);
  const yes = await visitor.post("/referrals/answer", { token, accept: true });
  expect(yes.body).toMatchObject({ status: "accepted", buyer: { phone: person.phone } });
  expect((await visitor.post("/referrals/answer", { token, accept: false })).body.code).toBe("WRONG_STEP");
  const [mine] = (await person.get("/me/referrals")).body.items;
  expect(mine.status).toBe("accepted");
  expect((await visitor.post("/referrals/link", { token: "not-a-link" })).status).toBe(404);
});

test("an answer after the link ended is refused, and the buyer is told once", async () => {
  const person = await t.signIn("Waiting buyer");
  const { id, phone } = await partner("HR");
  await ask(person, id);
  await t.owner.query("update referral set answer_ends_at = now() - interval '1 minute' where account_id = $1", [
    person.id,
  ]);
  const late = await t.client().post("/referrals/answer", { token: tokenFor(phone), accept: true });
  expect(late.body.code).toBe("WRONG_STEP");
  await endUnansweredReferrals(make.worker);
  await endUnansweredReferrals(make.worker);
  expect(await notices(person.id, "referral_no_answer")).toBe(1);
  const [mine] = (await person.get("/me/referrals")).body.items;
  expect(mine).toMatchObject({ status: "cancelled", answeredAt: null });
  expect((await ask(person, id)).status).toBe(201);
});

test("a no is final, and the same answer again after a lost reply changes nothing", async () => {
  const person = await t.signIn("Told no");
  const { id, phone } = await partner("TN");
  await ask(person, id);
  const token = tokenFor(phone);
  const visitor = t.client();
  for (let i = 0; i < 2; i++) {
    const reply = await visitor.post("/referrals/answer", { token, accept: false });
    expect(reply).toMatchObject({ status: 200, body: { status: "declined", buyer: null } });
  }
  const { rows } = await t.owner.query("select answered_at from referral where account_id = $1", [person.id]);
  expect((await visitor.post("/referrals/answer", { token, accept: true })).body.code).toBe("WRONG_STEP");
  expect(
    (await t.owner.query("select answered_at, status from referral where account_id = $1", [person.id])).rows,
  ).toEqual([{ ...rows[0], status: "declined" }]);
});

test("a yes and a no at once leave one answer", async () => {
  const person = await t.signIn("Two answers");
  const { id, phone } = await partner("AP");
  await ask(person, id);
  const token = tokenFor(phone);
  const replies = await Promise.all(
    [true, false, true, false].map((accept) => t.client().post("/referrals/answer", { token, accept })),
  );
  const given = new Set(replies.filter((reply) => reply.status === 200).map((reply) => reply.body.status));
  expect(given.size).toBe(1);
  for (const reply of replies) if (reply.status !== 200) expect(reply.body.code).toBe("WRONG_STEP");
  expect((await person.get("/me/referrals")).body.items[0].status).toBe([...given][0]);
});

test("a link ends with the partner's place in the list, and with the buyer's account", async () => {
  const person = await t.signIn("Leaves soon");
  const [one, two] = [await partner("KL"), await partner("KL", { name: "B. Nair" })];
  await ask(person, one.id);
  await ask(person, two.id);
  const visitor = t.client();
  await visitor.post("/referrals/answer", { token: tokenFor(two.phone), accept: true });
  await admin.patch(`/staff/professionals/${one.id}`, { active: false, reason: "Licence was lost" });
  expect((await visitor.post("/referrals/link", { token: tokenFor(one.phone) })).body.code).toBe("WRONG_STEP");
  await t.owner.query("update account set status = 'suspended' where id = $1", [person.id]);
  // Also after the yes: the number of somebody who left is given to nobody.
  const later = await visitor.post("/referrals/link", { token: tokenFor(two.phone) });
  expect(later.body.code).toBe("WRONG_STEP");
  expect(JSON.stringify(later.body)).not.toContain(person.phone);
});

test("a request says what it is about, and never where", async () => {
  const seller = await t.signIn("Has a home");
  const home = await make.home();
  const { propertyId } = await make.live(seller, { property: home });
  const person = await t.signIn("Asks about it");
  const { id, phone } = await partner("CG");
  expect((await ask(person, id, { propertyId })).status).toBe(201);
  const { facts } = (await t.client().post("/referrals/link", { token: tokenFor(phone) })).body;
  expect(facts.property).toEqual({
    type: "home",
    areaSqft: 1400,
    stateCode: "CG",
    locality: "Shankar Nagar",
    localityHi: expect.any(String),
    district: "Raipur",
    districtHi: expect.any(String),
  });
  const elsewhere = await partner("WB");
  expect((await ask(person, elsewhere.id, { propertyId })).body.problems.propertyId.code).toBe("wrong_choice");
});

test("a property that is not public is named only by its own seller", async () => {
  const seller = await t.signIn("Keeps a draft");
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const { propertyId } = made.body;
  const { id, phone } = await partner("CG", { name: "C. Rao" });
  const stranger = await t.signIn("Guesses ids");
  for (const guess of [propertyId, crypto.randomUUID()]) {
    expect((await ask(stranger, id, { propertyId: guess })).body.code).toBe("NOT_FOUND");
  }
  expect(lastText(phone)).toBeUndefined();
  expect((await ask(seller, id, { propertyId })).status).toBe(201);
});

test("a request that could not be sent is cancelled, not listed, and can be made again", async () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  const { id, phone } = await partner("GA");
  // Our sender reaches Indian numbers only.
  await t.owner.query("update professional set contact_encrypted = $2 where id = $1", [id, encrypt("+14155550100")]);
  const person = await t.signIn("Not sent");
  expect((await ask(person, id)).body.code).toBe("TRY_LATER");
  expect((await person.get("/me/referrals")).body.items).toEqual([]);
  await t.owner.query("update professional set contact_encrypted = $2 where id = $1", [id, encrypt(phone)]);
  expect((await ask(person, id)).status).toBe(201);
  expect((await person.get("/me/referrals")).body.items).toHaveLength(1);
  quiet.mockRestore();
});

test("ten requests a day are enough for one person", async () => {
  const person = await t.signIn("Asks everyone");
  const partners = await Promise.all(Array.from({ length: 11 }, (_, i) => partner("AS", { name: `Partner ${i}` })));
  const codes: number[] = [];
  for (const { id } of partners) codes.push((await ask(person, id)).status);
  expect(codes).toEqual([...Array(10).fill(201), 429]);
});

test("staff see the number of a partner, change it and find nothing under another id", async () => {
  const { id, phone } = await partner("BR", { name: "D. Sinha" });
  const listed = async () =>
    (await admin.get("/staff/professionals")).body.items.find((row: { id: string }) => row.id === id);
  expect(await listed()).toMatchObject({ name: "D. Sinha", contact: phone, active: true });
  const other = newPhone();
  const changed = await admin.patch(`/staff/professionals/${id}`, {
    contact: other,
    states: ["JH", "BR"],
    reason: "Moved the office",
  });
  expect(changed.status).toBe(200);
  expect(await listed()).toMatchObject({ contact: other, states: ["JH", "BR"] });
  const unknown = await admin.patch(`/staff/professionals/${crypto.randomUUID()}`, { active: false, reason: "Nobody" });
  expect(unknown.body.code).toBe("NOT_FOUND");
});

test("a partner who pays us stands after those who do not", async () => {
  await partner("MP", { name: "Aaa Pays", paysUs: true });
  await partner("MP", { name: "Zzz Does not" });
  await partner("MP", { name: "Bbb Surveys", kind: "surveyor" });
  const names = async (more = "") =>
    (await t.client().get(`/professionals?state=MP${more}`)).body.items.map((row: { name: string }) => row.name);
  expect(await names()).toEqual(["Bbb Surveys", "Zzz Does not", "Aaa Pays"]);
  expect(await names("&kind=surveyor")).toEqual(["Bbb Surveys"]);
});
