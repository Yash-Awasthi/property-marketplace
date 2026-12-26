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
     values ('search-test', 'CG', 'Raipur', 'Searchpur', 21.6, 81.9, 10, 'srcpr') returning id`,
  );
  localityId = rows[0].id;
  seller = await t.signIn("Search seller");
  const at = (latitude: number, longitude: number, more: object) =>
    make.home({ localityId, latitude, longitude, typedAddress: "Main road, Searchpur, Raipur", ...more });
  made.cheap = await make.live(seller, {
    property: await at(21.6, 81.9, { bedrooms: 2 }),
    terms: { pricePaise: 30_00_000_00 },
  });
  made.large = await make.live(seller, {
    property: await at(21.61, 81.91, { bedrooms: 4, area: { value: 3000, unit: "sqft" } }),
    terms: { pricePaise: 90_00_000_00 },
  });
  made.rent = await make.live(seller, { intent: "rent", property: await at(21.62, 81.92, { bedrooms: 3 }) });
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const ids = (reply: { body: { items: { id: string }[] } }) => reply.body.items.map((item) => item.id).sort();
const find = (query: string) => t.client().get(`/search?locality=${localityId}&${query}`);

test("the same place is found in Hindi, English and with spelling mistakes", async () => {
  const { id } = await make.place("Shankar Nagar");
  for (const q of ["Shankar Nagar", "shankarnagar", "Sankar Nagr", "शंकर नगर", "शंकरनगर"]) {
    const { items } = (await t.client().get(`/localities?q=${encodeURIComponent(q)}`)).body;
    expect(items[0]?.id, q).toBe(id);
  }
});

test("results obey every filter", async () => {
  expect(ids(await find(""))).toEqual([made.cheap!.propertyId, made.large!.propertyId].sort());
  expect(ids(await find("intent=rent"))).toEqual([made.rent!.propertyId]);
  expect(ids(await find("bedrooms=3"))).toEqual([made.large!.propertyId]);
  expect(ids(await find("maxPrice=500000000"))).toEqual([made.cheap!.propertyId]);
  expect(ids(await find("minArea=2000&type=home,flat"))).toEqual([made.large!.propertyId]);
  expect(ids(await find("type=plot"))).toEqual([]);
  expect((await find("sort=price_high")).body.items[0].id).toBe(made.large!.propertyId);
  expect((await find("sort=price_low&limit=1")).body).toMatchObject({ next: 1, total: 2 });
});

test("a drawn shape, a map area and a distance keep only what is inside", async () => {
  const around = (x: number, y: number, d = 0.004) =>
    [`${x - d},${y - d}`, `${x + d},${y - d}`, `${x + d},${y + d}`, `${x - d},${y + d}`].join(";");
  expect(ids(await find(`shape=${encodeURIComponent(around(81.9, 21.6))}`))).toEqual([made.cheap!.propertyId]);
  expect(ids(await find("box=81.905,21.605,81.915,21.615"))).toEqual([made.large!.propertyId]);
  expect(ids(await find("near=81.9,21.6&within=1"))).toEqual([made.cheap!.propertyId]);
  expect(ids(await find("near=81.9,21.6&within=3"))).toHaveLength(2);
});

test("a search with nothing names the filter that removes the most", async () => {
  const { body } = await find("bedrooms=9&maxPrice=9500000000");
  expect(body).toMatchObject({ total: 0, relax: { filter: "bedrooms", results: 2 } });
});

test("unknown filters are refused, so religion or caste can never be one", async () => {
  for (const query of ["religion=x", "caste=x", "constructor=x", "type=palace", "box=1,2"]) {
    expect((await find(query)).status, query).toBe(400);
  }
});

test("three sellers of one property make one result with a price range", async () => {
  const { propertyId } = made.cheap!;
  for (const [index, name] of ["Second", "Third"].entries()) {
    const other = await t.signIn(name);
    await make.live(other, { propertyId, role: "representative", terms: { pricePaise: (31 + index) * 1_00_000_00 } });
  }
  const { items } = (await find("bedrooms=2&maxPrice=500000000")).body;
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ low: 30_00_000_00, high: 32_00_000_00, sellers: 3 });
  const page = (await t.client().get(`/properties/${propertyId}/sellers`)).body;
  expect(page.items).toHaveLength(3);
});

test("a card gives the price that matches the filter, then the range of all sellers", async () => {
  const { items } = (await find("bedrooms=2&maxPrice=305000000")).body;
  expect(items[0]).toMatchObject({
    low: 30_00_000_00,
    high: 30_00_000_00,
    sellers: 1,
    allLow: 30_00_000_00,
    allHigh: 32_00_000_00,
    allSellers: 3,
  });
});

test("between two prices only a property with an offer there is listed and counted", async () => {
  const id = made.cheap!.propertyId;
  // Its offers are 30, 31 and 32 lakh rupees, here in paise. Sides: at an offer, between two, below all, above all, turned around.
  for (const [least, most, found] of [
    [300000000, 300000000, true],
    [305000000, 315000000, true],
    [310000001, 319999999, false],
    [320000000, 330000000, true],
    [200000000, 299999999, false],
    [320000001, 400000000, false],
    [320000000, 300000000, false],
  ] as const) {
    const { body } = await find(`bedrooms=2&type=home,flat&minPrice=${least}&maxPrice=${most}`);
    const listed = ids({ body }).includes(id);
    expect({ listed, total: body.total }, `${least} to ${most}`).toEqual({ listed: found, total: body.items.length });
  }
});

test("the map groups points and shows single ones", async () => {
  const query = `locality=${localityId}&box=81.89,21.59,81.92,21.62`;
  const near = (await t.client().get(`/search/map?zoom=16&${query}`)).body.items;
  expect(near).toHaveLength(2);
  expect(near[0].id).toBeTruthy();
  const far = (await t.client().get(`/search/map?zoom=5&${query}`)).body.items;
  expect(far).toHaveLength(1);
  expect(far[0]).toMatchObject({ count: 2, id: null });
});

test("distances are given as straight lines, with nearby places", async () => {
  const { body } = await t
    .client()
    .get(`/properties/${made.cheap!.propertyId}/distances?latitude=21.61&longitude=81.9`);
  expect(body.basis).toBe("straight_line");
  expect(body.chosen.metres).toBeGreaterThan(1100);
  expect(body.chosen.metres).toBeLessThan(1125);
});

test("without the seller's yes no result, filter or map tells where the pin is", async () => {
  const { propertyId } = await make.live(seller, {
    publicPlace: false,
    property: await make.home({
      localityId,
      latitude: 21.65,
      longitude: 81.95,
      typedAddress: "Main road, Searchpur, Raipur",
    }),
  });
  const has = async (query: string) => ids(await find(query)).includes(propertyId);
  const card = (await find("")).body.items.find((item: { id: string }) => item.id === propertyId);
  expect(card).toMatchObject({ exactPlace: false, latitude: 21.6, longitude: 81.9 });
  expect(await has("box=81.945,21.645,81.955,21.655")).toBe(false);
  expect(await has("near=81.95,21.65&within=1")).toBe(false);
  expect(await has("near=81.9,21.6&within=1")).toBe(true);
  const map = (await t.client().get(`/search/map?zoom=16&locality=${localityId}&box=81.94,21.64,81.96,21.66`)).body;
  expect(map.items).toEqual([]);
});

test("a price trend is shown only with enough records", async () => {
  await t.owner.query(
    `insert into locality_price values ($1, '2026-10-01', 'home', 'sale', 29, 100), ($1, '2026-11-01', 'home', 'sale', 30, 110)`,
    [localityId],
  );
  const { body } = await t.client().get(`/localities/${localityId}/prices`);
  expect(body).toMatchObject({ basis: "asking", minimumRecords: 30 });
  expect(body.items).toHaveLength(1);
  expect(body.items[0].month).toBe("2026-11-01");
});
