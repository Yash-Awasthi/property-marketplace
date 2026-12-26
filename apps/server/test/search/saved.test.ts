import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { tellSavedChanges } from "../../src/clock/saved.ts";
import * as clock from "../../src/clock.ts";
import { filtersOff } from "../../src/settings.ts";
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

/** The counts of the alerts of a search, each time after a day has gone by for it and for every offer. */
async function watch(name: string, filters: object) {
  const buyer = await t.signIn(name);
  await buyer.post("/me/consents", { purpose: "alerts", given: true });
  expect((await buyer.post("/me/searches", { name, filters })).status).toBe(201);
  return async () => {
    await t.owner.query(
      `update saved_search set created_at = created_at - interval '25 hours', last_sent_at = last_sent_at - interval '25 hours',
         seen_until = seen_until - interval '25 hours' where account_id = $1`,
      [buyer.id],
    );
    await t.owner.query("update offer set published_at = published_at - interval '25 hours'");
    await clock.buildSearch(make.worker);
    await clock.sendSearchAlerts(make.worker);
    const { rows } = await t.owner.query(
      "select (data ->> 'count')::int as count from notification where account_id = $1 and template = 'search_match' and channel = 'site' order by created_at",
      [buyer.id],
    );
    return rows.map((row) => row.count as number);
  };
}

test("an alert is for a new offer that itself meets the price and the seller of the search", async () => {
  const owner = await t.signIn("First offer");
  const at = await make.home({ localityId, latitude: 21.78, longitude: 81.9 });
  const { propertyId } = await make.live(owner, { property: at, terms: { pricePaise: 45_00_000_00 } });
  const under = await watch("Under 50 lakh", { locality: localityId, maxPrice: "500000000", minPrice: "400000000" });
  const owners = await watch("Owners", { locality: localityId, seller: "owner", minPrice: "440000000" });
  const all = await watch("Everything", { locality: localityId, minArea: "1300", maxArea: "1450" });
  for (const look of [under, owners, all]) await look();
  const before = [await under(), await owners(), await all()];

  const broker = { role: "broker", propertyId };
  await make.live(await t.signIn("Dear broker"), { ...broker, terms: { pricePaise: 90_00_000_00 } });
  expect(await under()).toEqual(before[0]);
  expect(await owners()).toEqual(before[1]);
  await make.live(await t.signIn("Fair broker"), { ...broker, terms: { pricePaise: 48_00_000_00 } });
  expect(await under()).toEqual([...before[0]!, 1]);
  expect(await owners()).toEqual(before[1]);
});

test("a new seller of a known property is news where no price or seller is asked for", async () => {
  const at = await make.home({ localityId, latitude: 21.79, longitude: 81.88, bedrooms: 6 });
  const { propertyId } = await make.live(await t.signIn("Six rooms"), { property: at });
  const look = await watch("Six rooms", { locality: localityId, bedrooms: "6" });
  await look();
  const before = (await look()).length;
  await make.live(await t.signIn("Second of six"), { role: "broker", propertyId });
  expect(await look()).toHaveLength(before + 1);
});

test("a filter that is switched off no longer narrows the alerts of a saved search", async () => {
  const look = await watch("Facing east", { locality: localityId, facing: "e", bedrooms: "8" });
  await look();
  const at = await make.home({ localityId, latitude: 21.8, longitude: 81.93, bedrooms: 8 });
  await make.live(await t.signIn("Faces nowhere"), { property: at });
  expect(await look()).toEqual([]);
  filtersOff.add("facing");
  try {
    const more = await make.home({ localityId, latitude: 21.82, longitude: 81.89, bedrooms: 8 });
    await make.live(await t.signIn("Faces nowhere either"), { property: more });
    expect(await look()).toEqual([1]);
  } finally {
    filtersOff.delete("facing");
  }
});

test("a day of notices about a saved property is a day in India", async () => {
  const { offerId, propertyId } = await make.live(await t.signIn("Lowers at night"));
  const buyer = await t.signIn("Reads at night");
  await buyer.post("/me/consents", { purpose: "alerts", given: true });
  await buyer.put(`/me/saved/${propertyId}`);
  await tellSavedChanges(make.worker);
  vi.useFakeTimers({ toFake: ["Date"] });
  for (const at of ["2026-12-24T17:00:00Z", "2026-12-24T23:00:00Z"]) {
    vi.setSystemTime(new Date(at));
    await t.owner.query("update offer set price_paise = price_paise * 0.9, updated_at = now() where id = $1", [
      offerId,
    ]);
    await tellSavedChanges(make.worker);
  }
  vi.useRealTimers();
  const { rows } = await t.owner.query(
    `select right(dedupe_key, 10) as day from notification
     where account_id = $1 and channel = 'site' and template = 'saved_cheaper' order by 1`,
    [buyer.id],
  );
  expect(rows).toEqual([{ day: "2026-12-24" }, { day: "2026-12-25" }]);
});

test("a lower rent of a saved property is told while it is also for sale", async () => {
  const both = await t.signIn("Sells or lets");
  const at = await make.home({ localityId, latitude: 21.83, longitude: 81.9 });
  const sale = await make.live(both, { property: at });
  const rent = await make.live(both, { intent: "rent", propertyId: sale.propertyId });
  const buyer = await t.signIn("Would rent");
  await buyer.post("/me/consents", { purpose: "alerts", given: true });
  await buyer.put(`/me/saved/${sale.propertyId}`);
  const price = (offer: string, paise: number, age = "0 hours") =>
    t.owner.query("update offer set price_paise = $2, updated_at = now() - $3::interval where id = $1", [
      offer,
      paise,
      age,
    ]);
  const known = async () =>
    (
      await t.owner.query(
        "select known_state, known_low_paise::float8 as low from saved_property where account_id = $1",
        [buyer.id],
      )
    ).rows[0];
  const told = async () => {
    await tellSavedChanges(make.worker);
    const { rows } = await t.owner.query(
      "delete from notification where account_id = $1 and template in ('saved_cheaper', 'saved_back', 'saved_added') and channel = 'site' returning template",
      [buyer.id],
    );
    // One notice a day for each kind, so the others of the same day are taken away too.
    await t.owner.query("delete from notification where account_id = $1", [buyer.id]);
    return rows.map((row) => row.template);
  };
  expect(await told()).toEqual([]);
  expect(await known()).toEqual({ known_state: "sale,rent:2000000", low: 45_00_000_00 });
  await price(rent.offerId, 18_000_00);
  expect(await told()).toEqual(["saved_cheaper"]);
  expect(await told()).toEqual([]);
  await price(sale.offerId, 40_00_000_00);
  expect(await told()).toEqual(["saved_cheaper"]);
  expect(await known()).toEqual({ known_state: "sale,rent:1800000", low: 40_00_000_00 });

  // A rent that goes up and comes down on one day is no news.
  await price(rent.offerId, 19_000_00);
  expect(await told()).toEqual([]);
  await price(rent.offerId, 18_000_00);
  expect(await told()).toEqual([]);

  // The sale ends for good. The rent is still watched.
  await t.owner.query("update offer set status = 'closed', updated_at = now() - interval '2 days' where id = $1", [
    sale.offerId,
  ]);
  await price(rent.offerId, 18_000_00, "2 days");
  expect(await told()).toEqual([]);
  expect(await known()).toEqual({ known_state: "rent", low: 18_000_00 });
  await price(rent.offerId, 15_000_00);
  expect(await told()).toEqual(["saved_cheaper"]);

  // A sale beside the rent is news once.
  await t.owner.query("update offer set status = 'live', updated_at = now() where id = $1", [sale.offerId]);
  expect(await told()).toEqual(["saved_added"]);
  expect(await told()).toEqual([]);
  expect(await known()).toEqual({ known_state: "sale,rent:1500000", low: 40_00_000_00 });
});
