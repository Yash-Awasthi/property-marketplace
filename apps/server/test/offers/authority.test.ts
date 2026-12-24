import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let offerId: string;
let propertyId: string;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Papers Seller");
  await make.verify(seller);
  ({ offerId, propertyId } = await make.live(seller));
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

test("a broker needs a registration and an owner's consent, and the owner can withdraw it", async () => {
  const owner = await t.signIn("Real Owner");
  const { propertyId } = await make.live(owner);
  const broker = await t.signIn("Broker");
  const made = await broker.post("/offers", { intent: "sale", sellerRole: "broker", propertyId, terms: make.SALE });
  await make.verify(broker);
  for (let i = 0; i < 3; i++) await make.photo(broker, made.body.id);
  const own = await broker.post(`/offers/${made.body.id}/authority`, {
    kind: "owner_consent",
    ownerContact: broker.phone,
  });
  expect(own.status).toBe(400);
  await broker.post(`/offers/${made.body.id}/authority`, { kind: "owner_consent", ownerContact: owner.phone });
  await broker.post(`/offers/${made.body.id}/submit`);

  const asked = (await owner.get("/me/consent-requests")).body.items;
  expect(asked).toHaveLength(1);
  expect((await broker.get("/me/consent-requests")).body.items).toHaveLength(0);
  expect((await owner.post(`/me/consent-requests/${asked[0].id}`, { allow: true })).body.ownershipChecked).toBe(true);
  expect((await broker.get(`/offers/${made.body.id}`)).body.status).toBe("checking");
  await make.verify(broker, "rera_agent");
  expect((await broker.get(`/offers/${made.body.id}`)).body.status).toBe("live");
  const page = (await t.client().get(`/properties/${propertyId}`)).body;
  expect(page.sellers.map((seller: { role: string }) => seller.role).sort()).toEqual(["broker", "owner"]);

  expect(
    (await t.signIn("Stranger").then((x) => x.delete(`/properties/${propertyId}/broker-consents/${made.body.id}`)))
      .status,
  ).toBe(404);
  expect((await owner.delete(`/properties/${propertyId}/broker-consents/${made.body.id}`)).status).toBe(204);
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toHaveLength(1);
});

test("a broker's friend cannot stand in for the owner", async () => {
  const broker = await t.signIn("Sly broker");
  const friend = await t.signIn("Friend");
  const made = await broker.post("/offers", {
    intent: "sale",
    sellerRole: "broker",
    property: await make.home(),
    terms: make.SALE,
  });
  await broker.post(`/offers/${made.body.id}/authority`, { kind: "owner_consent", ownerContact: friend.phone });
  const [asked] = (await friend.get("/me/consent-requests")).body.items;
  const reply = await friend.post(`/me/consent-requests/${asked.id}`, { allow: true });
  expect(reply.body).toEqual({ allowed: true, ownershipChecked: false });
  expect((await broker.get(`/offers/${made.body.id}`)).body.authority[0]).toMatchObject({
    result: "pending",
    note: "owner_agreed",
  });
});

test("checklist papers are reviewed, and buyers see only their state", async () => {
  const [reviewer] = await make.reviewers();
  const documentId = await make.document(seller, "checklist");
  expect((await seller.post(`/offers/${offerId}/papers`, { kind: "no_such", documentId })).status).toBe(404);
  const paper = await seller.post(`/offers/${offerId}/papers`, { kind: "tax_receipt", documentId });
  expect(paper.status).toBe(201);
  const shown = async () =>
    (await t.client().get(`/properties/${propertyId}`)).body.sellers.find(
      (row: { offerId: string }) => row.offerId === offerId,
    ).papers;
  expect(await shown()).toEqual([{ kind: "tax_receipt", result: "pending" }]);
  const decision = { result: "passed", reason: "Receipt for this year" };
  expect((await seller.post(`/staff/papers/${paper.body.id}/decision`, decision)).status).toBe(403);
  expect((await reviewer!.post(`/staff/papers/${paper.body.id}/decision`, decision)).status).toBe(200);
  expect(await shown()).toEqual([{ kind: "tax_receipt", result: "passed" }]);
  expect((await reviewer!.post(`/staff/papers/${paper.body.id}/decision`, decision)).body.code).toBe("WRONG_STEP");
  const own = await seller.get(`/offers/${offerId}`);
  expect(own.body.checklist.find((row: { kind: string }) => row.kind === "tax_receipt").result).toBe("passed");
});
