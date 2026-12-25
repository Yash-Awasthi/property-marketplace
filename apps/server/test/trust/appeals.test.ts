import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { type AccountState, refusal, ruleFor } from "../../src/restriction.ts";
import { switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await make.staffMember("admin");
  if (env.STAFF_PASSKEY === "on") await make.passkeySession(admin);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const WHY = "Forged papers";
const act = (who: Client, id: string, action: string, reason = WHY) =>
  who.post(`/staff/accounts/${id}/action`, { action, reason });
const approve = (who: Client, id: string) => who.post(`/staff/approvals/${id}`, { decision: "approved" });
const rows = async (query: string, values: unknown[]) => (await t.owner.query(query, values)).rows;
const statusOf = async (id: string) =>
  (await rows("select status::text from account where id = $1", [id]))[0].status as string;
const notices = async (id: string) =>
  (await rows("select template from notification where account_id = $1 and topic in ('security', 'offers')", [id])).map(
    (row) => row.template as string,
  );

/** A ban the way staff make it, and the person signed in again for the appeal. */
async function ban(who: Client, reason = WHY) {
  const [one] = await make.reviewers();
  const asked = await act(one, who.id, "suspend", reason);
  expect((await approve(admin, asked.body.id)).status).toBe(200);
  return t.signIn("Back", who.phone);
}

const decide = (who: Client, number: number, outcome = "changed") =>
  who.post(`/staff/complaints/${number}/appeal-decision`, { outcome, reason: "The originals were shown" });

test.each<[string, string, string, AccountState[]]>([
  ["read public pages", "GET", "/search", ["active", "restricted", "leaving"]],
  ["new listing", "POST", "/offers", ["active"]],
  ["upload", "POST", "/documents", ["active"]],
  ["new chat", "POST", "/offers/:id/conversations", ["active"]],
  ["call", "POST", "/conversations/:id/calls", ["active"]],
  ["visit", "POST", "/conversations/:id/visits", ["active"]],
  ["answer in a chat", "POST", "/conversations/:id/messages", ["active", "restricted"]],
  ["report", "POST", "/complaints", ["active", "restricted", "leaving"]],
  ["appeal", "POST", "/offers/:id/appeal", ["active", "restricted", "leaving", "suspended"]],
  ["download", "GET", "/me/data", ["active", "restricted", "leaving", "suspended"]],
  ["correct or delete", "POST", "/me/data-requests", ["active", "restricted", "leaving", "suspended"]],
])("%s is open to the accounts of the table", (_action, method, path, allowed) => {
  const states: AccountState[] = ["active", "restricted", "leaving", "suspended"];
  expect(states.filter((state) => !refusal(state, ruleFor(method, `/v1${path}`)))).toEqual(allowed);
});

test("each account is told its own state", async () => {
  const [one] = await make.reviewers();
  const active = await t.signIn("Active");
  const restricted = await t.signIn("Restricted");
  await act(one, restricted.id, "restrict");
  const leaving = await t.signIn("Leaving");
  await t.owner.query("update account set delete_after = now() + interval '7 days' where id = $1", [leaving.id]);
  const banned = await ban(await t.signIn("Banned"));

  expect((await active.get("/me")).body).toMatchObject({ status: "active", restriction: null });
  expect((await restricted.get("/me")).body).toMatchObject({ status: "restricted", restriction: { reason: WHY } });
  expect((await banned.get("/me")).body).toMatchObject({ status: "suspended", restriction: { reason: WHY } });
  expect((await leaving.get("/me")).body).toMatchObject({ status: "leaving", restriction: null });
});

test("live offers are paused, removed or hidden, and the person is told", async () => {
  const [one] = await make.reviewers();
  const seller = await t.signIn("Seller");
  const { offerId, propertyId } = await make.live(seller);
  const shown = async () => (await t.client().get(`/properties/${propertyId}`)).body.available as boolean;

  await act(one, seller.id, "restrict");
  expect(await make.statusOf(offerId)).toBe("paused");
  expect(await shown()).toBe(false);
  await act(one, seller.id, "restore");
  expect(await make.statusOf(offerId)).toBe("live");

  await t.owner.query("update account set delete_after = now() + interval '7 days' where id = $1", [seller.id]);
  expect(await make.evaluate(offerId)).toBe("paused");
  await t.owner.query("update account set delete_after = null where id = $1", [seller.id]);

  const back = await ban(seller);
  expect(await make.statusOf(offerId)).toBe("removed");
  expect(await notices(seller.id)).toEqual(
    expect.arrayContaining(["account_restricted", "decision_undone", "appeal_open", "offer_removed"]),
  );
  expect((await back.get("/me/notifications")).status).toBe(200);
});

test("a ban is appealed, heard by somebody new and lifted by two people", async () => {
  const [one, two] = await make.reviewers();
  const seller = await t.signIn("Banned seller");
  const { offerId } = await make.live(seller);
  const asked = await act(one, seller.id, "suspend");
  expect((await approve(two, asked.body.id)).body.code).toBe("NOT_ALLOWED");
  await approve(admin, asked.body.id);
  const recorded = await rows(
    "select action from audit_event where subject_id = any($1) and action in ('account.suspend', 'offer.remove')",
    [[seller.id, offerId]],
  );
  expect(recorded.map((row) => row.action).sort()).toEqual(["account.suspend", "offer.remove"]);

  const back = await t.signIn("Banned seller", seller.phone);
  const account = await back.post("/me/appeal", { reason: "These papers are my own" });
  expect(account.status).toBe(201);
  expect((await back.post("/me/appeal", { reason: "Asking a second time" })).status).toBe(409);
  const offer = await back.post(`/offers/${offerId}/appeal`, { reason: "The home is really there" });
  expect(offer.status).toBe(201);

  expect((await decide(one, account.body.number)).body.code).toBe("SECOND_PERSON");
  expect((await decide(admin, account.body.number)).body.code).toBe("SECOND_PERSON");
  const decided = await decide(two, account.body.number);
  expect(decided.body).toMatchObject({ outcome: "changed", approvalId: expect.any(String) });
  expect(await statusOf(seller.id)).toBe("suspended");
  expect((await approve(admin, decided.body.approvalId)).status).toBe(200);
  expect(await statusOf(seller.id)).toBe("active");
  expect((await back.get("/me")).status).toBe(401);

  expect((await decide(two, offer.body.number)).status).toBe(200);
  expect(await make.statusOf(offerId)).toBe("draft");
});

test("lifting a ban or making it a restriction needs a second person", async () => {
  const [one] = await make.reviewers();
  const person = await t.signIn("Under age");
  await ban(person, "under_age");
  for (const action of ["restore", "restrict"]) {
    expect((await act(one, person.id, action)).body.action).toBe(`account.${action}`);
    expect(await statusOf(person.id)).toBe("suspended");
  }
  expect((await act(one, person.id, "suspend")).body.code).toBe("WRONG_STEP");
  const asked = await act(one, person.id, "restrict", "Now of age");
  await approve(admin, asked.body.id);
  expect(await statusOf(person.id)).toBe("restricted");
  const back = await t.signIn("Under age", person.phone);
  expect((await back.get("/me")).body.restriction).toEqual({ reason: "Now of age", until: null });
});

test("a removed offer does not come back beside another open one", async () => {
  const [, two] = await make.reviewers();
  const { seller, offerId, propertyId } = await make.removedOffer();
  const again = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    propertyId,
    terms: make.SALE,
  });
  expect(again.status).toBe(201);
  const appeal = await seller.post(`/offers/${offerId}/appeal`, { reason: "These are my own photos" });
  expect((await decide(two, appeal.body.number)).body.code).toBe("OFFER_EXISTS");
  expect(await make.statusOf(offerId)).toBe("removed");
  expect((await decide(two, appeal.body.number, "kept")).status).toBe(200);
});

test("a restriction is looked at by a second person", async () => {
  const [one, two] = await make.reviewers();
  const person = await t.signIn("To review");
  await act(one, person.id, "restrict");
  const waiting = async () =>
    (await two.get("/staff/restrictions")).body.items.find((item: { id: string }) => item.id === person.id);
  const hours = (Date.parse((await waiting()).until) - Date.now()) / 3_600_000;
  expect(Math.round(hours)).toBe(48);
  expect((await act(one, person.id, "restrict")).body.code).toBe("SECOND_PERSON");
  expect((await act(two, person.id, "restrict")).status).toBe(200);
  expect(await waiting()).toBeUndefined();
  expect((await act(two, person.id, "restrict")).body.code).toBe("WRONG_STEP");
});

test("repeated confirmed warnings about payments restrict the sender, who can appeal", async () => {
  const [one, two] = await make.reviewers();
  const seller = await t.signIn("Asks for money");
  const { offerId } = await make.live(seller);
  const confirm = async () => {
    const buyer = await t.signIn("Asked for money");
    const chat = await buyer.post(`/offers/${offerId}/conversations`, {
      message: { id: crypto.randomUUID(), body: "Is it free to see?" },
    });
    const id = crypto.randomUUID();
    await seller.post(`/conversations/${chat.body.id}/messages`, { id, body: "Send the token amount first" });
    const report = await buyer.post("/complaints", {
      category: "fraud",
      subjectType: "message",
      subjectId: id,
      description: "Money was asked before a visit",
    });
    await one.post(`/staff/complaints/${report.body.number}/decision`, { outcome: "upheld", reason: "It was asked" });
  };

  switches.autoRestrict = false;
  for (let i = 0; i < 3; i++) await confirm();
  expect(await statusOf(seller.id)).toBe("active");
  switches.autoRestrict = true;
  await confirm();

  expect(await statusOf(seller.id)).toBe("restricted");
  expect(await make.statusOf(offerId)).toBe("paused");
  expect((await seller.get("/me")).body.restriction).toMatchObject({
    reason: "payment_requests",
    until: expect.any(String),
  });
  expect(await notices(seller.id)).toContain("account_restricted");

  const appeal = await seller.post("/me/appeal", { reason: "That is our usual booking step" });
  expect((await decide(one, appeal.body.number)).body.code).toBe("SECOND_PERSON");
  expect((await decide(two, appeal.body.number)).status).toBe(200);
  expect(await statusOf(seller.id)).toBe("active");
  expect(await make.statusOf(offerId)).toBe("live");

  // What was confirmed before the lifting does not count again.
  await confirm();
  expect(await statusOf(seller.id)).toBe("active");
});
