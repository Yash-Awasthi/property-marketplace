import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../../src/env.ts";
import { type AccountState, refusal, ruleFor } from "../../src/restriction.ts";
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
  expect(recorded.map((row): string => row.action).sort()).toEqual(["account.suspend", "offer.remove"]);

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
  // The request from above is given back, with the reason it was asked with.
  const asked = await act(one, person.id, "restrict", "Now of age");
  await approve(admin, asked.body.id);
  expect(await statusOf(person.id)).toBe("restricted");
  const back = await t.signIn("Under age", person.phone);
  expect((await back.get("/me")).body.restriction).toEqual({ reason: WHY, until: null });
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

test("an offer that lost a dispute stays when the appeal is won", async () => {
  const [, two] = await make.reviewers();
  const { rivalOfferId, offerId, rival } = await make.frozenProperty();
  await make.decideCheck(rivalOfferId, "dispute", "failed", "The deed was cancelled in 2019");
  await make.decideCheck(offerId, "dispute");
  const appeal = await rival.post(`/offers/${rivalOfferId}/appeal`, { reason: "The court has upheld the deed" });
  expect((await decide(two, appeal.body.number)).status).toBe(200);
  expect(await make.statusOf(rivalOfferId)).toBe("draft");
  expect((await rival.post(`/offers/${rivalOfferId}/submit`)).status).toBe(200);
  expect(await make.statusOf(rivalOfferId)).toBe("checking");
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

  for (let i = 0; i < 2; i++) await confirm();
  expect(await statusOf(seller.id)).toBe("active");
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

test("confirmed warnings about staff go to the administrators, and an appeal of staff needs two of them", async () => {
  const [one, two] = await make.reviewers();
  const seller = await make.staffMember("support", "Colleague who sells");
  const { offerId } = await make.live(seller);
  for (let i = 0; i < 3; i++) {
    const buyer = await t.signIn("Asked by staff");
    const chat = await buyer.post(`/offers/${offerId}/conversations`, {
      message: { id: crypto.randomUUID(), body: "Is it free to see?" },
    });
    const id = crypto.randomUUID();
    await seller.post(`/conversations/${chat.body.id}/messages`, { id, body: "Send the token amount first" });
    const report = { category: "fraud", subjectType: "message", subjectId: id, description: "Money was asked" };
    const { number } = (await buyer.post("/complaints", report)).body;
    await one.post(`/staff/complaints/${number}/decision`, { outcome: "upheld", reason: "It was asked" });
  }
  expect(await statusOf(seller.id)).toBe("active");
  expect(await notices(admin.id)).toContain("staff_warned");

  const second = await make.staffMember("admin", "Second admin");
  if (env.STAFF_PASSKEY === "on") await make.passkeySession(second);
  const asked = await act(admin, seller.id, "restrict");
  expect((await approve(second, asked.body.id)).status).toBe(200);
  const { number } = (await seller.post("/me/appeal", { reason: "That is our usual booking step" })).body;
  expect((await decide(two, number)).body.code).toBe("NOT_ALLOWED");
  const third = await make.staffMember("admin", "Third admin");
  if (env.STAFF_PASSKEY === "on") await make.passkeySession(third);
  const { approvalId } = (await decide(third, number)).body;
  expect(await statusOf(seller.id)).toBe("restricted");
  expect((await approve(second, approvalId)).status).toBe(200);
  expect(await statusOf(seller.id)).toBe("active");
});

const APPEAL = { reason: "This is my own home and the facts are right." };

/** Staff decide, the person told appeals, and another reviewer changes it. Returns what that person reads. */
async function changed(person: Client, id: string, url: string, action: string) {
  const [one, two] = await make.reviewers();
  expect((await one.post(url, { action, reason: "wrong_facts" })).status).toBe(200);
  const appeal = await person.post(`/decisions/${id}/appeal`, APPEAL);
  expect(appeal.status).toBe(201);
  expect((await decide(two, appeal.body.number)).status).toBe(200);
  return (await person.get(`/complaints/${appeal.body.number}`)).body;
}

async function listed() {
  const seller = await t.signIn("Appealing seller");
  return { seller, ...(await make.live(seller)) };
}
const page = async (propertyId: string) => (await t.client().get(`/properties/${propertyId}`)).body;

test("a changed decision shows the photo again, and a removed one is only asked for", async () => {
  const { seller, offerId, propertyId } = await listed();
  await make.photo(seller, offerId);
  const [file] = (await page(propertyId)).media;
  const url = `/staff/media/${file.id}/action`;
  const shown = async () => (await page(propertyId)).media.some((item: { id: string }) => item.id === file.id);
  expect(await changed(seller, file.id, url, "hide")).toMatchObject({
    category: "decision",
    aboutDecision: "media.hide",
  });
  expect(await shown()).toBe(true);
  expect(await changed(seller, file.id, url, "remove")).toMatchObject({ aboutDecision: "media.remove" });
  expect(await shown()).toBe(false);
  const counted = await rows(
    "select 1 from complaint where subject_id = $1 and outcome = 'upheld' and category = 'decision'",
    [file.id],
  );
  expect(counted).toEqual([]);
});

test.each([
  ["its time is over", "late"],
  ["the seller deleted it", "deleted"],
])("an appeal about a hidden photo is still decided when %s", async (_why, how) => {
  const [one, two] = await make.reviewers();
  const { seller, offerId, propertyId } = await listed();
  await make.photo(seller, offerId);
  const [file] = (await page(propertyId)).media;
  await one.post(`/staff/media/${file.id}/action`, { action: "hide", reason: "wrong_facts" });
  const { number } = (await seller.post(`/decisions/${file.id}/appeal`, APPEAL)).body;
  if (how === "late")
    await rows("update media set hidden_until = now() - interval '1 minute' where id = $1", [file.id]);
  else expect((await seller.delete(`/media/${file.id}`)).status).toBe(204);
  expect((await decide(two, number)).body).toMatchObject({ outcome: "changed", undone: false });
  expect((await seller.get(`/complaints/${number}`)).body).toMatchObject({
    undone: false,
    appeal: { outcome: "changed" },
  });
});

/** A buyer who wrote a review of the seller after a visit. */
async function reviewed() {
  const { seller, offerId } = await listed();
  const buyer = await t.signIn("Appealing buyer");
  await make.verify(buyer);
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Can I see it?" },
  });
  const startsAt = new Date(Date.now() + 7_200_000).toISOString();
  const visit = (await buyer.post(`/conversations/${chat.body.id}/visits`, { startsAt })).body;
  await seller.post(`/visits/${visit.id}/confirm`);
  await t.owner.query("update visit set starts_at = now() - interval '1 hour' where id = $1", [visit.id]);
  for (const who of [buyer, seller]) await who.post(`/visits/${visit.id}/complete`);
  const review = await buyer.post(`/visits/${visit.id}/review`, { rating: 1, body: "A text about the visit." });
  const shown = async () => (await t.client().get(`/sellers/${seller.id}`)).body.reviews.length as number;
  return { buyer, id: review.body.id as string, shown };
}

test("a changed decision shows the review of a visit again", async () => {
  const { buyer, id, shown } = await reviewed();
  expect(await changed(buyer, id, `/staff/reviews/${id}/action`, "hide")).toMatchObject({ undone: true });
  expect(await shown()).toBe(1);
});

/** Removed as an order of a court asks. */
async function removeByOrder(subjectType: string, subjectId: string, secret = false) {
  const [one, two] = await make.reviewers();
  const made = await one.post("/staff/orders", {
    kind: "court",
    authority: "District Court, Raipur",
    reference: "Case 12 of 2026",
    demand: "Remove the review and keep its records",
    subjectType,
    subjectId,
    secret,
    receivedAt: new Date(Date.now() - 360_000).toISOString(),
  });
  const body = { action: "removed", outcome: "Removed as the court asked" };
  expect((await two.post(`/staff/orders/${made.body.id}/decision`, body)).status).toBe(200);
}

test("a review removed by an order is not shown again, by a reviewer or by an older appeal", async () => {
  const [one, two] = await make.reviewers();
  const { buyer, id, shown } = await reviewed();
  await one.post(`/staff/reviews/${id}/action`, { action: "hide", reason: "wrong_facts" });
  const { number } = (await buyer.post(`/decisions/${id}/appeal`, APPEAL)).body;
  await removeByOrder("review", id);
  const show = await one.post(`/staff/reviews/${id}/action`, { action: "show", reason: "mistake" });
  expect(show.body.code).toBe("WRONG_STEP");
  expect((await decide(two, number)).body).toMatchObject({ outcome: "changed", undone: false });
  expect(await shown()).toBe(0);
});

test("a changed decision shows the review of a place again", async () => {
  const author = await t.signIn("Appealing neighbour");
  const [{ id: place }] = await rows("select id from locality where kind = 'locality' order by name_en limit 1", []);
  const made = await author.put(`/localities/${place}/reviews/mine`, {
    water: 4,
    body: "Water comes twice a day and the lanes are calm.",
    lives: "now",
    fromYear: 2020,
  });
  await changed(author, made.body.id, `/staff/place-reviews/${made.body.id}/action`, "hide");
  const shown = async () => (await t.client().get(`/localities/${place}/reviews`)).body.items.length as number;
  expect(await shown()).toBe(1);

  // Its author does not learn of a secret order.
  await removeByOrder("locality_review", made.body.id, true);
  const [one] = await make.reviewers();
  const show = await one.post(`/staff/place-reviews/${made.body.id}/action`, { action: "show", reason: "mistake" });
  expect(show.body.code).toBe("WRONG_STEP");
  expect(await shown()).toBe(0);
  expect(await rows("select state, hidden_reason from locality_review where id = $1", [made.body.id])).toEqual([
    { state: "hidden", hidden_reason: "other" },
  ]);
});

test("a changed decision resumes a paused offer and ends a freeze", async () => {
  const { seller, offerId, propertyId } = await listed();
  await changed(seller, offerId, `/staff/offers/${offerId}/action`, "pause");
  expect(await make.statusOf(offerId)).toBe("live");
  await changed(seller, propertyId, `/staff/properties/${propertyId}/action`, "freeze");
  expect(await page(propertyId)).toMatchObject({ frozen: false });
  expect(await make.statusOf(offerId)).toBe("live");
});

test("whoever reported without an account asks for the second review with the code", async () => {
  const [one, two] = await make.reviewers();
  const { propertyId } = await listed();
  const visitor = t.client();
  const report = await visitor.post("/complaints", {
    category: "other",
    subjectType: "property",
    subjectId: propertyId,
    description: "This house is not there",
  });
  const { number, code } = report.body;
  await one.post(`/staff/complaints/${number}/decision`, { outcome: "not_upheld", reason: "It is there" });
  expect((await visitor.get(`/complaints/${number}?code=${code}`)).body.canAppeal).toBe(true);
  expect((await visitor.post(`/complaints/${number}/appeal`, APPEAL)).status).toBe(401);
  expect((await visitor.post(`/complaints/${number}/appeal`, { ...APPEAL, code: "wrong" })).status).toBe(404);
  expect((await visitor.post(`/complaints/${number}/appeal`, { ...APPEAL, code })).status).toBe(201);
  expect((await decide(two, number)).status).toBe(200);
});

test("an offer removed by an order stays removed when its seller appeals", async () => {
  const [one] = await make.reviewers();
  for (const [subject, secret] of [
    ["offer", false],
    ["property", true],
  ] as const) {
    const { seller, offerId, propertyId } = await listed();
    await removeByOrder(subject, subject === "offer" ? offerId : propertyId, secret);
    const appeal = await seller.post(`/offers/${offerId}/appeal`, APPEAL);
    expect(appeal.status).toBe(201);
    // The offer can have moved to another property since, so the order no longer names its property.
    if (subject === "property") {
      const other = await listed();
      await t.owner.query("update offer set property_id = $2 where id = $1", [offerId, other.propertyId]);
    }
    expect((await decide(one, appeal.body.number)).body.code).toBe("WRONG_STEP");
    expect(await make.statusOf(offerId)).toBe("removed");
    expect((await decide(one, appeal.body.number, "kept")).status).toBe(200);
  }
});

test("an order about an offer that staff removed before holds against the appeal", async () => {
  const [, two] = await make.reviewers();
  const { seller, offerId } = await make.removedOffer();
  await removeByOrder("offer", offerId);
  const appeal = await seller.post(`/offers/${offerId}/appeal`, APPEAL);
  expect((await decide(two, appeal.body.number)).body.code).toBe("WRONG_STEP");
});

test("only the writer of an appeal reads its words", async () => {
  const [one] = await make.reviewers();
  const accused = await t.signIn("Accused person");
  const report = { category: "harassment", subjectType: "account", subjectId: accused.id, description: "Rude to me" };
  const reason = "I was alone at home when this happened";
  const refused = { outcome: "not_upheld", reason: "Nothing was found" };

  const reporter = await t.signIn("Reporting person");
  const { number } = (await reporter.post("/complaints", report)).body;
  await one.post(`/staff/complaints/${number}/decision`, refused);
  expect((await reporter.post(`/complaints/${number}/appeal`, { reason })).status).toBe(201);
  expect((await reporter.get(`/complaints/${number}`)).body.appeal).toMatchObject({ reason, outcome: null });
  const seen = (await accused.get(`/complaints/${number}`)).body;
  expect(seen.appeal).toEqual({ outcome: null, createdAt: expect.any(String), decidedAt: null });

  // A visitor is known by the code of the report.
  const visitor = t.client();
  const made = (await visitor.post("/complaints", report)).body;
  await one.post(`/staff/complaints/${made.number}/decision`, refused);
  await visitor.post(`/complaints/${made.number}/appeal`, { reason, code: made.code });
  expect((await visitor.get(`/complaints/${made.number}?code=${made.code}`)).body.appeal.reason).toBe(reason);
  expect((await accused.get(`/complaints/${made.number}`)).body.appeal).not.toHaveProperty("reason");
});

test("only the side that a decision went against can appeal it", async () => {
  const [one, two] = await make.reviewers();
  const { seller, offerId } = await listed();
  const reporter = await t.signIn("Winning reporter");
  const report = { category: "wrong_details", subjectType: "offer", subjectId: offerId, description: "Wrong price" };
  const decided = async (outcome: string) => {
    const { number } = (await reporter.post("/complaints", report)).body;
    await one.post(`/staff/complaints/${number}/decision`, { outcome, reason: "The papers were read" });
    return `/complaints/${number}`;
  };
  for (const [outcome, winner, loser] of [
    ["upheld", reporter, seller],
    ["not_upheld", seller, reporter],
  ] as const) {
    const path = await decided(outcome);
    expect((await winner.get(path)).body.canAppeal).toBe(false);
    expect((await winner.post(`${path}/appeal`, APPEAL)).body.code).toBe("NOT_ALLOWED");
    expect((await loser.get(path)).body.canAppeal).toBe(true);
    expect((await loser.post(`${path}/appeal`, APPEAL)).status).toBe(201);
    expect((await loser.get(path)).body.canAppeal).toBe(false);
    expect((await loser.post(`${path}/appeal`, APPEAL)).body.code).toBe("WRONG_STEP");
    expect((await decide(two, Number(path.split("/")[2]), "kept")).status).toBe(200);
  }
});

test("a reviewer who is a side of the report does not decide its appeal", async () => {
  const [one, two] = await make.reviewers();
  const seller = await make.staffMember("reviewer", "Selling reviewer");
  const { offerId } = await make.live(seller);
  const other = await t.signIn("Reported seller");
  const { offerId: otherOffer } = await make.live(other);
  const about = (subjectId: string) => ({
    category: "wrong_details",
    subjectType: "offer",
    subjectId,
    description: "The price is wrong",
  });
  // The subject of the report.
  const reporter = await t.signIn("Reports a reviewer");
  const first = (await reporter.post("/complaints", about(offerId))).body.number;
  await one.post(`/staff/complaints/${first}/decision`, { outcome: "not_upheld", reason: "The price is right" });
  await reporter.post(`/complaints/${first}/appeal`, APPEAL);
  expect((await decide(seller, first)).body.code).toBe("NOT_ALLOWED");
  expect((await decide(two, first)).status).toBe(200);
  // The one who made the report.
  const second = (await seller.post("/complaints", about(otherOffer))).body.number;
  await one.post(`/staff/complaints/${second}/decision`, { outcome: "upheld", reason: "The price is wrong" });
  await other.post(`/complaints/${second}/appeal`, APPEAL);
  expect((await decide(seller, second)).body.code).toBe("NOT_ALLOWED");
  expect((await decide(two, second)).status).toBe(200);
});

test("the seller learns nothing of a secret order, and never reads what staff wrote about one", async () => {
  for (const [secret, closedReason] of [
    [true, "other"],
    [false, "legal_order"],
  ] as const) {
    const { seller, offerId } = await listed();
    await removeByOrder("offer", offerId, secret);
    const own = (await seller.get("/me/offers")).body.items.find((item: { id: string }) => item.id === offerId);
    expect(own.closedReason).toBe(closedReason);
    const { number } = (await seller.post(`/offers/${offerId}/appeal`, APPEAL)).body;
    const seen = (await seller.get(`/complaints/${number}`)).body;
    expect(seen.description).toBe("Decided by staff");
    expect(JSON.stringify(seen)).not.toContain("court");
  }
});

test("of two reviewers who answer an appeal at once, one decides it", async () => {
  const [one, two] = await make.reviewers();
  const third = await make.staffMember("reviewer", "Reviewer Three");
  if (env.STAFF_PASSKEY === "on") await make.passkeySession(third);
  for (let i = 0; i < 5; i++) {
    const person = await t.signIn("Restricted once");
    await act(one, person.id, "restrict");
    const { number } = (await person.post("/me/appeal", { reason: "These papers are my own" })).body;
    const replies = await Promise.all([decide(two, number, "kept"), decide(third, number, "changed")]);
    expect(replies.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([200, 409]);
  }
});

test("staff neither read, answer nor decide a report about themselves", async () => {
  const [one, two] = await make.reviewers();
  const seller = await make.staffMember("reviewer", "Reviewer with a chat");
  if (env.STAFF_PASSKEY === "on") await make.passkeySession(seller);
  const { offerId, propertyId } = await make.live(seller);
  const buyer = await t.signIn("Reports a message");
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it free to see?" },
  });
  const messageId = crypto.randomUUID();
  await seller.post(`/conversations/${chat.body.id}/messages`, { id: messageId, body: "Send the token amount first" });
  const decision = { outcome: "not_upheld", reason: "Nothing was found" };
  for (const [subjectType, subjectId] of [
    ["message", messageId],
    ["property", propertyId],
  ]) {
    const report = { category: "fraud", subjectType, subjectId, description: "Money was asked" };
    const { number } = (await buyer.post("/complaints", report)).body;
    const path = `/staff/complaints/${number}`;
    const access = {
      subjectType: "conversation",
      subjectId: chat.body.id,
      complaint: number,
      reason: "Reading the case",
    };
    for (const reply of [
      await seller.get(path),
      await seller.post(`${path}/reply`, { body: "It was not me" }),
      await seller.post(`${path}/decision`, decision),
      await seller.post("/staff/access", access),
    ]) {
      expect(reply).toMatchObject({ status: 403, body: { code: "NOT_ALLOWED" } });
    }
    const listed = async (who: Client, list: string, key: string) =>
      (await who.get(list)).body[key].some((item: { number: number }) => item.number === number);
    const queue = ["/staff/queues/complaints", "items"] as const;
    expect([await listed(one, ...queue), await listed(seller, ...queue)]).toEqual([true, false]);
    if (subjectType === "property") {
      const page = [`/staff/properties/${propertyId}`, "complaints"] as const;
      expect([await listed(one, ...page), await listed(seller, ...page)]).toEqual([true, false]);
    }
    expect((await one.post(`/staff/complaints/${number}/decision`, decision)).status).toBe(200);
    expect((await buyer.post(`/complaints/${number}/appeal`, APPEAL)).status).toBe(201);
    const appeals = ["/staff/queues/appeals", "items"] as const;
    expect([await listed(two, ...appeals), await listed(seller, ...appeals)]).toEqual([true, false]);
    expect((await decide(seller, number)).body.code).toBe("NOT_ALLOWED");
    expect((await decide(two, number)).status).toBe(200);
  }
});
