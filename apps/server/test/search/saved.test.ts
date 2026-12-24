import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let localityId: string;
const made: Record<string, { propertyId: string; offerId: string }> = {};
let seller: Client;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  // A place of its own keeps other test files out of these results.
  const { rows } = await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, radius_km, search_keys)
     values ('saved-test', 'CG', 'Raipur', 'Savedpur', 21.8, 81.9, 5, 'svdpr') returning id`,
  );
  localityId = rows[0].id;
  seller = await t.signIn("Search seller");
  const at = (latitude: number, longitude: number, more: object) =>
    make.home({ localityId, latitude, longitude, typedAddress: "Main road, Savedpur, Raipur", ...more });
  made.cheap = await make.live(seller, {
    property: await at(21.8, 81.9, { bedrooms: 2 }),
    terms: { pricePaise: 30_00_000_00 },
  });
  made.large = await make.live(seller, {
    property: await at(21.81, 81.91, { bedrooms: 4, area: { value: 3000, unit: "sqft" } }),
    terms: { pricePaise: 90_00_000_00 },
  });
  made.rent = await make.live(seller, { intent: "rent", property: await at(21.82, 81.92, { bedrooms: 3 }) });
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const ids = (reply: { body: { items: { id: string }[] } }) => reply.body.items.map((item) => item.id).sort();

test("saved properties, comparison and saved searches belong to one person", async () => {
  const buyer = await t.signIn("Collector");
  await buyer.put(`/me/saved/${made.large!.propertyId}`);
  await buyer.put(`/me/saved/${made.large!.propertyId}`);
  expect(ids(await buyer.get("/me/saved"))).toEqual([made.large!.propertyId]);
  expect((await buyer.get(`/properties/${made.large!.propertyId}`)).body.saved).toBe(true);
  await buyer.delete(`/me/saved/${made.large!.propertyId}`);
  expect((await buyer.get("/me/saved")).body.items).toEqual([]);

  const order = [made.rent!.propertyId, made.cheap!.propertyId];
  const compared = await buyer.put("/me/comparison", { properties: order });
  expect(compared.body.items.map((item: { id: string }) => item.id)).toEqual(order);
  expect((await buyer.put("/me/comparison", { properties: [order[0], order[0]] })).status).toBe(400);
  expect((await t.client().get(`/properties?ids=${order.join(",")}`)).body.items).toHaveLength(2);

  const saved = await buyer.post("/me/searches", { name: "Near work", filters: { intent: "sale", bedrooms: "2" } });
  expect(saved.status).toBe(201);
  expect((await buyer.post("/me/searches", { name: "Bad", filters: { caste: "x" } })).status).toBe(400);
  expect((await seller.patch(`/me/searches/${saved.body.id}`, { frequency: "off" })).status).toBe(404);
  expect((await buyer.patch(`/me/searches/${saved.body.id}`, { frequency: "off" })).body.frequency).toBe("off");
});

test("only a public property can be saved or compared, and a closed one shows little", async () => {
  const buyer = await t.signIn("Late collector");
  const other = await t.signIn("Short seller");
  const at = await make.home({ localityId, latitude: 21.83, longitude: 81.93 });
  const open = await make.live(other, { property: at });
  const draft = await other.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home({ localityId, latitude: 21.84, longitude: 81.94 }),
  });
  expect((await buyer.put(`/me/saved/${draft.body.propertyId}`)).status).toBe(404);
  expect((await buyer.put("/me/comparison", { properties: [draft.body.propertyId] })).status).toBe(404);

  expect((await buyer.put(`/me/saved/${open.propertyId}`)).status).toBe(204);
  expect((await buyer.put("/me/comparison", { properties: [open.propertyId] })).status).toBe(200);
  await other.post(`/offers/${open.offerId}/close`, { reason: "sold" });

  const [card] = (await buyer.get("/me/saved")).body.items;
  expect(card).toMatchObject({ id: open.propertyId, page: "closed", typedAddress: "", photo: null, photos: [] });
  expect([card.latitude, card.longitude]).toEqual([21.8, 81.9]);
  expect((await t.client().get(`/properties?ids=${open.propertyId}`)).body.items).toEqual([]);
  // What is there already may stay, but it is not added again.
  const kept = await buyer.put("/me/comparison", { properties: [open.propertyId, made.cheap!.propertyId] });
  expect(kept.status).toBe(200);
  await buyer.put("/me/comparison", { properties: [] });
  expect((await buyer.put("/me/comparison", { properties: [open.propertyId] })).status).toBe(404);
  await buyer.delete(`/me/saved/${open.propertyId}`);
  expect((await buyer.put(`/me/saved/${open.propertyId}`)).status).toBe(404);
});
