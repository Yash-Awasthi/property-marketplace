import { afterAll, beforeAll, expect, test } from "vitest";
import { startTest, type Test } from "../help.ts";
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

test("an edit made on an old copy is refused", async () => {
  const seller = await t.signIn("Two tabs");
  const { offerId } = await make.live(seller);
  const { version } = (await seller.get(`/offers/${offerId}`)).body;
  const match = { "if-match": `"${version}"` };
  expect((await seller.patch(`/offers/${offerId}`, { pricePaise: 44_00_000_00 }, match)).status).toBe(200);
  const old = await seller.patch(`/offers/${offerId}`, { pricePaise: 43_00_000_00 }, match);
  expect(old).toMatchObject({ status: 409, body: { code: "CHANGED" } });
  const { prices } = (
    await t.client().get(`/properties/${(await seller.get(`/offers/${offerId}`)).body.propertyId}/history`)
  ).body;
  expect(prices.at(-1).pricePaise).toBe(44_00_000_00);
});

test("nobody can see or change another person's offer", async () => {
  const [a, b] = await Promise.all([t.signIn("Mine"), t.signIn("Not mine")]);
  const made = await a.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  const path = `/offers/${made.body.id}`;
  const tries = await Promise.all([
    b.get(path),
    b.patch(path, { pricePaise: 100_00 }),
    b.post(`${path}/submit`),
    b.post(`${path}/close`, { reason: "sold" }),
    b.post(`${path}/media`, { kind: "photo", bytes: 10 }),
    b.post(`${path}/authority`, { kind: "owner_consent", ownerContact: a.phone }),
  ]);
  expect(tries.map((reply) => reply.status)).toEqual([404, 404, 404, 404, 404, 404]);
});

test("an owner's sale closes every sale offer, and a broker's word does not", async () => {
  const owner = await t.signIn("Selling");
  const { propertyId, offerId } = await make.live(owner);
  const other = await t.signIn("Holds power");
  const helper = await make.live(other, { propertyId, role: "representative" });
  expect(helper.status).toBe("live");
  const saver = await t.signIn("Watcher");
  await t.owner.query("insert into saved_property values ($1, $2)", [saver.id, propertyId]);
  const second = await other.post(`/offers/${helper.offerId}/close`, { reason: "sold" });
  expect(second.body).toEqual({ closed: [helper.offerId], ownerMustConfirm: true });
  expect((await t.client().get(`/properties/${propertyId}`)).body.sellers).toHaveLength(1);
  await owner.post(`/offers/${offerId}/close`, { reason: "sold" });
  expect((await t.client().get(`/properties/${propertyId}`)).body).toMatchObject({ available: false });
  expect((await saver.get("/me/notifications")).body.items[0].template).toBe("saved_closed");
});
