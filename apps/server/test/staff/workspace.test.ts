import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let reviewer: Client;
let second: Client;
let support: Client;
let admin: Client;
let plain: Client;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [reviewer, second] = await make.reviewers();
  support = await make.staffMember("support");
  admin = await make.staffMember("admin");
  plain = await t.signIn("Plain Person");
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const WHY = { reason: "wrong_facts" };
const APPEAL = { reason: "This is my own home and the facts are right." };

async function listed() {
  const seller = await t.signIn("Workspace Seller");
  return { seller, ...(await make.live(seller)) };
}
const page = async (propertyId: string) => (await t.client().get(`/properties/${propertyId}`)).body;
const workspace = async (id: string) => (await reviewer.get(`/staff/properties/${id}`)).body;
const notices = async (who: Client, template: string) =>
  (await t.owner.query("select 1 from notification where account_id = $1 and template = $2", [who.id, template]))
    .rowCount;
const answer = (number: number, outcome = "changed") =>
  second.post(`/staff/complaints/${number}/appeal-decision`, { outcome, reason: "Looked again at it" });

/** Everybody who may not act is refused, and nothing changes. */
async function onlyReviewers(url: string, body: object) {
  expect((await t.client().post(url, body)).status).toBe(401);
  expect((await plain.post(url, body)).body.code).toBe("NOT_ALLOWED");
  expect((await support.post(url, body)).body.code).toBe("NOT_ALLOWED");
}

test("one answer holds the property, its offers, files and reports, reached from any of them", async () => {
  const { seller, offerId, propertyId } = await listed();
  await make.paper(seller, offerId);
  const report = await plain.post("/complaints", {
    category: "other",
    subjectType: "property",
    subjectId: propertyId,
    description: "This house is not there",
  });
  expect(report.status).toBe(201);

  const found = await workspace(propertyId);
  expect(found.property).toMatchObject({ id: propertyId, status: "open", frozen: false });
  expect(found.offers[0]).toMatchObject({ id: offerId, sellerId: seller.id, sellerName: "Workspace Seller" });
  expect(found.offers[0].checks.length).toBeGreaterThan(0);
  expect(found.offers[0].authority.length).toBeGreaterThan(0);
  expect(found.media).toHaveLength(3);
  expect(found.complaints[0]).toMatchObject({ subjectId: propertyId, outcome: null });
  expect(found.verifications.length).toBeGreaterThan(0);

  for (const id of [offerId, found.media[0].id]) expect((await workspace(id)).property.id).toBe(propertyId);
  for (const who of [support, admin]) expect((await who.get(`/staff/properties/${propertyId}`)).status).toBe(200);
  expect((await plain.get(`/staff/properties/${propertyId}`)).status).toBe(403);
  expect((await t.client().get(`/staff/properties/${propertyId}`)).status).toBe(401);
  expect((await reviewer.get(`/staff/properties/${crypto.randomUUID()}`)).status).toBe(404);
});

test("one photo is hidden, brought back and removed", async () => {
  const { seller, offerId, propertyId } = await listed();
  await make.photo(seller, offerId);
  const [file] = (await page(propertyId)).media;
  const url = `/staff/media/${file.id}/action`;
  const address = (file.variants[0].url as string).replace("/v1", "");
  const shown = async () => (await page(propertyId)).media.some((item: { id: string }) => item.id === file.id);

  await onlyReviewers(url, { action: "hide", ...WHY });
  expect((await reviewer.post(url, { action: "hide" })).status).toBe(400);
  expect((await reviewer.post(url, { action: "hide", ...WHY })).status).toBe(200);
  expect(await shown()).toBe(false);
  expect((await t.client().get(address)).status).toBe(404);
  expect(await notices(seller, "photo_hidden")).toBeGreaterThan(0);

  const appealed = await seller.post(`/decisions/${file.id}/appeal`, APPEAL);
  expect(appealed.status).toBe(201);
  expect((await seller.post(`/decisions/${file.id}/appeal`, APPEAL)).body.code).toBe("WRONG_STEP");
  expect((await plain.post(`/decisions/${file.id}/appeal`, APPEAL)).status).toBe(404);
  expect(
    (
      await reviewer.post(`/staff/complaints/${appealed.body.number}/appeal-decision`, {
        outcome: "kept",
        reason: "My own decision",
      })
    ).body.code,
  ).toBe("SECOND_PERSON");
  expect((await answer(appealed.body.number)).status).toBe(200);

  // The change itself showed the photo again.
  expect((await second.post(url, { action: "show", reason: "mistake" })).body.code).toBe("WRONG_STEP");
  expect(await shown()).toBe(true);
  expect((await t.client().get(address)).status).toBe(200);
  expect((await seller.post(`/decisions/${file.id}/appeal`, APPEAL)).body.code).toBe("WRONG_STEP");

  expect((await admin.post(url, { action: "remove", ...WHY })).status).toBe(200);
  expect(await shown()).toBe(false);
  expect((await t.client().get(address)).status).toBe(404);
  const found = await workspace(propertyId);
  expect(found.media.some((item: { id: string }) => item.id === file.id)).toBe(false);
  expect(found.complaints[0]).toMatchObject({ subjectType: "media", subjectId: file.id });
  expect(found.audit.map((row: { action: string }) => row.action)).toEqual(
    expect.arrayContaining(["media.hide", "media.show", "media.remove"]),
  );
});

test("one review is hidden from the seller page and shown again", async () => {
  const { seller, offerId, propertyId } = await listed();
  const buyer = await t.signIn("Reviewing Buyer");
  await make.verify(buyer);
  const chat = await buyer.post(`/offers/${offerId}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Can I see it?" },
  });
  const startsAt = new Date(Date.now() + 7_200_000).toISOString();
  const visit = (await buyer.post(`/conversations/${chat.body.id}/visits`, { startsAt })).body;
  await seller.post(`/visits/${visit.id}/confirm`);
  await t.owner.query("update visit set starts_at = now() - interval '1 hour' where id = $1", [visit.id]);
  for (const who of [buyer, seller]) await who.post(`/visits/${visit.id}/complete`);
  const review = await buyer.post(`/visits/${visit.id}/review`, { rating: 1, body: "A text about somebody else." });
  expect(review.status).toBe(201);
  const url = `/staff/reviews/${review.body.id}/action`;
  const count = async () => (await t.client().get(`/sellers/${seller.id}`)).body.reviews.length;

  await onlyReviewers(url, { action: "hide", ...WHY });
  expect((await reviewer.post(url, { action: "hide", ...WHY })).status).toBe(200);
  expect(await count()).toBe(0);
  expect((await page(propertyId)).sellers[0].reviews.count).toBe(0);
  expect(await notices(buyer, "review_hidden")).toBeGreaterThan(0);
  expect((await reviewer.post(url, { action: "hide", ...WHY })).body.code).toBe("WRONG_STEP");
  expect((await seller.post(`/decisions/${review.body.id}/appeal`, APPEAL)).status).toBe(404);
  expect((await buyer.post(`/decisions/${review.body.id}/appeal`, APPEAL)).status).toBe(201);
  expect((await workspace(propertyId)).reviews[0]).toMatchObject({ hiddenReason: "wrong_facts" });

  expect((await admin.post(url, { action: "show", reason: "mistake" })).status).toBe(200);
  expect(await count()).toBe(1);
});

test("an offer is paused, resumed and removed", async () => {
  const { seller, offerId, propertyId } = await listed();
  const url = `/staff/offers/${offerId}/action`;
  const sellers = async () => (await page(propertyId)).sellers.length;

  await onlyReviewers(url, { action: "pause", ...WHY });
  expect((await reviewer.post(url, { action: "resume", ...WHY })).body.code).toBe("WRONG_STEP");
  expect((await reviewer.post(url, { action: "pause", ...WHY })).body).toEqual({ status: "paused" });
  expect(await sellers()).toBe(0);
  expect(await notices(seller, "offer_hidden")).toBeGreaterThan(0);
  await make.evaluate(offerId);
  expect(await make.statusOf(offerId)).toBe("paused");
  expect((await seller.post(`/decisions/${offerId}/appeal`, APPEAL)).status).toBe(201);

  expect((await admin.post(url, { action: "resume", reason: "mistake" })).body).toEqual({ status: "live" });
  expect(await sellers()).toBe(1);

  expect((await reviewer.post(url, { action: "remove", reason: "fraud" })).body).toEqual({ status: "removed" });
  expect(await sellers()).toBe(0);
  expect(await notices(seller, "offer_removed")).toBeGreaterThan(0);
  expect((await seller.post(`/offers/${offerId}/appeal`, APPEAL)).status).toBe(201);
});

test("a property is frozen and released", async () => {
  const { seller, offerId, propertyId } = await listed();
  const url = `/staff/properties/${propertyId}/action`;
  const contact = async () => {
    const buyer = await t.signIn("Asking Buyer");
    return buyer.post(`/offers/${offerId}/conversations`, {
      message: { id: crypto.randomUUID(), body: "Is it still available?" },
    });
  };

  await onlyReviewers(url, { action: "freeze", ...WHY });
  expect((await reviewer.post(url, { action: "release", ...WHY })).body.code).toBe("WRONG_STEP");
  expect((await reviewer.post(url, { action: "freeze", reason: "no_right" })).status).toBe(200);
  expect(await page(propertyId)).toMatchObject({ frozen: true });
  expect((await contact()).body.code).toBe("FROZEN");
  expect(await notices(seller, "property_paused")).toBeGreaterThan(0);
  expect((await seller.post(`/decisions/${propertyId}/appeal`, APPEAL)).status).toBe(201);

  expect((await admin.post(url, { action: "release", reason: "mistake" })).status).toBe(200);
  expect(await page(propertyId)).toMatchObject({ frozen: false });
  expect((await contact()).status).toBe(201);
  expect(await make.statusOf(offerId)).toBe("live");
});

test("releasing a property that two people proved to own does not freeze it again", async () => {
  const { propertyId, offerId, rivalOfferId } = await make.frozenProperty();
  const released = await reviewer.post(`/staff/properties/${propertyId}/action`, {
    action: "release",
    reason: "mistake",
  });
  expect(released.status).toBe(200);
  await make.evaluate(offerId);
  await make.evaluate(rivalOfferId);
  expect(await page(propertyId)).toMatchObject({ frozen: false });
});

test("staff who sell the property cannot act on it", async () => {
  const { seller, offerId, propertyId } = await listed();
  await t.makeStaff(seller.id, "reviewer");
  const [file] = (await page(propertyId)).media;
  for (const [url, action] of [
    [`/staff/media/${file.id}/action`, "hide"],
    [`/staff/offers/${offerId}/action`, "pause"],
    [`/staff/properties/${propertyId}/action`, "freeze"],
  ] as const) {
    expect((await seller.post(url, { action, ...WHY })).body.code).toBe("NOT_ALLOWED");
  }
});
