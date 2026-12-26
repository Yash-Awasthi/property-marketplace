import { afterAll, beforeAll, expect, test } from "vitest";
import { endUnansweredReferrals } from "../../src/clock/referrals.ts";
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
