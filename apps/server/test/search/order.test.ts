import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, test } from "vitest";
import { filters } from "../../src/modules/search/filters.ts";
import { FACTORS, OTHER_SORTS, SELLER_ORDER } from "../../src/modules/search/order.ts";
import { switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let manyId: string;
let fewId: string;
let seller: Client;
const few: { propertyId: string; offerId: string }[] = [];
const MANY = 5000;

async function locality(code: string, latitude: number, longitude: number) {
  const { rows } = await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, radius_km, search_keys)
     values ($1, 'CG', 'Raipur', $1, $2, $3, 20, $1) returning id`,
    [code, latitude, longitude],
  );
  return rows[0].id as string;
}

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  manyId = await locality("order-many", 21.05, 81.05);
  fewId = await locality("order-few", 22.0, 82.5);
  seller = await t.signIn("Order seller");
  // Two homes that differ in nothing the order looks at.
  for (const latitude of [22.0, 22.02]) {
    const property = await make.home({
      localityId: fewId,
      latitude,
      longitude: 82.5,
      typedAddress: "Main road, Orderpur, Raipur",
    });
    few.push(await make.live(seller, { property }));
  }
  // Every tenth seller has not agreed to show the exact place. All dates are the same, so ties are many.
  await t.owner.query(
    `with places as (
       insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft)
       select 'home', 'CG', $1, 'House ' || n || ', Orderpur', '492007', 21.0 + (n % 50) * 0.002, 81.0 + (n / 50) * 0.001,
         'map', 500 + n from generate_series(0, $3::int - 1) n returning id, area_sqft::int - 500 as n)
     insert into offer (property_id, seller_id, seller_role, intent, status, price_paise, authority_checked_at, rule_set_id,
       published_at, availability_confirmed_at, public_place_agreed_at, public_place_text)
     select id, $2, 'owner', 'sale', 'live', 1000000 + n * 100, now(),
       (select rule_set_id from offer where id = $4), now(), now(),
       case when n % 10 <> 0 then now() end, case when n % 10 <> 0 then 'test' end
     from places`,
    [manyId, seller.id, MANY, few[0]!.offerId],
  );
}, 300_000);
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const get = (path: string) => t.client().get(path);
const order = async (query: string) =>
  (await get(`/search?${query}`)).body.items.map((item: { id: string }) => item.id) as string[];

test("the policy says what the code does", async () => {
  const policy = await readFile(new URL("../../../../docs/legal/listing-ranking-policy.md", import.meta.url), "utf8");
  const section = policy.split("## How search results are ordered")[1]!.split("\n## ")[0]!;
  const listed = [...section.matchAll(/^\d+\. (.+)$/gm)].map((match) => match[1]!);
  expect(listed).toHaveLength(FACTORS.length);
  for (const [index, factor] of FACTORS.entries()) expect(listed[index]).toContain(factor.policy);
  const weights = FACTORS.map((factor) => factor.weight);
  expect(weights).toEqual([...weights].sort((a, b) => b - a));
  expect(section).toContain(OTHER_SORTS.policy);
  expect(policy).toContain(SELLER_ORDER.policy);
  for (const sort of OTHER_SORTS.sorts) expect(filters.safeParse({ sort }).success, sort).toBe(true);
});

test("5,000 properties: each appears once over all pages", async () => {
  for (const sort of ["best", "newest"]) {
    const seen: string[] = [];
    // No search gives more than 1,000, so the whole set is read in five price bands.
    for (let band = 0; band < 5; band++) {
      const range = `minPrice=${1_000_000 + band * 100_000}&maxPrice=${1_000_000 + band * 100_000 + 99_900}`;
      for (let after: number | null = 0; after !== null; ) {
        const { body }: { body: { items: { id: string }[]; next: number | null } } = await get(
          `/search?locality=${manyId}&sort=${sort}&${range}&limit=50&after=${after}`,
        );
        seen.push(...body.items.map((item) => item.id));
        after = body.next;
      }
    }
    expect(seen).toHaveLength(MANY);
    expect(new Set(seen).size).toBe(MANY);
  }
}, 300_000);

test("after 1,000 results it says so and names a filter that narrows", async () => {
  const first = (await get(`/search?locality=${manyId}`)).body;
  expect(first).toMatchObject({ total: 1000, more: true, most: 1000, suggest: "maxPrice" });
  const last = (await get(`/search?locality=${manyId}&after=990&limit=50`)).body;
  expect(last.items).toHaveLength(10);
  expect(last.next).toBeNull();
  expect((await get(`/search?locality=${manyId}&after=1001`)).status).toBe(400);
  expect((await get(`/search?locality=${fewId}`)).body).toMatchObject({ more: false, suggest: null });
});

test("the map counts every property once, in at most 200 points", async () => {
  for (const [box, zoom] of [
    ["80.9,20.9,81.3,21.2", 22],
    ["80.9,20.9,81.3,21.2", 9],
    ["81.0,21.0,81.03,21.04", 18],
  ] as const) {
    const [west, south, east, north] = box.split(",").map(Number);
    // A seller without a yes counts at the centre of the locality, never at the pin.
    const { rows } = await t.owner.query(
      `select count(*)::int as n from property p join offer o on o.property_id = p.id join locality l on l.id = p.locality_id
       where p.locality_id = $1 and o.status = 'live'
         and case when o.public_place_agreed_at is null then l.longitude else p.longitude end between $2 and $4
         and case when o.public_place_agreed_at is null then l.latitude else p.latitude end between $3 and $5`,
      [manyId, west, south, east, north],
    );
    const { items } = (await get(`/search/map?locality=${manyId}&box=${box}&zoom=${zoom}`)).body;
    expect(items.length).toBeLessThanOrEqual(200);
    expect(items.reduce((sum: number, item: { count: number }) => sum + item.count, 0)).toBe(rows[0].n);
  }
});

test("wrong coordinates, shapes and distances name their field", async () => {
  const shape = (corners: string) => `shape=${encodeURIComponent(corners)}`;
  const many = Array.from({ length: 101 }, (_, i) => `${81 + i / 1000},${21 + (i % 2) / 1000}`).join(";");
  for (const [query, field, code] of [
    ["box=1,2", "box", "wrong"],
    ["box=81,200,82,201", "box", "wrong"],
    ["box=82,21,81,22", "box", "wrong"],
    ["box=2,48,3,49", "box", "outside_india"],
    [shape("81,21;82,21"), "shape", "too_few"],
    [shape(many), "shape", "too_many"],
    [shape("2,48;3,48;3,49"), "shape", "outside_india"],
    [shape("81,21;82,22;82,21;81,22"), "shape", "boundary_crossed"],
    [shape("75,15;85,15;85,25;75,25"), "shape", "area_too_big"],
    ["near=2,48", "near", "outside_india"],
    ["near=81", "near", "wrong"],
    ["near=81,21&within=500", "within", "too_large"],
    ["near=81,21&within=0", "within", "too_small"],
  ] as const) {
    const reply = await get(`/search?${query}`);
    expect(reply.status, query).toBe(400);
    expect(reply.body.problems[field]?.code, query).toBe(code);
  }
  // A view wider than the country is cut to it.
  expect((await get("/search?box=40,-10,120,60")).status).toBe(200);
});

test("the best order follows distance, then freshness, and can be turned back", async () => {
  const [south, north] = [few[0]!.propertyId, few[1]!.propertyId];
  const query = `locality=${fewId}`;
  expect(await order(`${query}&near=82.5,22.0`)).toEqual([south, north]);
  expect(await order(`${query}&near=82.5,22.02`)).toEqual([north, south]);
  await t.owner.query("update offer set availability_confirmed_at = now() - interval '10 days' where id = $1", [
    few[1]!.offerId,
  ]);
  expect(await order(query)).toEqual([south, north]);
  switches.publishedOrder = false;
  try {
    expect(await order(query)).toEqual([south, north]);
  } finally {
    switches.publishedOrder = true;
  }
});

test("payment changes neither the order of results nor of sellers", async () => {
  const { propertyId } = few[0]!;
  const other = await t.signIn("Seller with more checks");
  const second = await make.live(other, { propertyId, role: "representative" });
  const sorts = ["best", "newest", "price_low", "price_high", "area_low", "area_high"];
  const all = () => Promise.all(sorts.map((sort) => order(`locality=${fewId}&sort=${sort}`)));
  const sellers = async () => (await get(`/properties/${propertyId}/sellers`)).body;
  const before = { results: await all(), sellers: await sellers() };
  expect(before.sellers.order).toEqual(SELLER_ORDER.keys);
  expect(before.sellers.items[0].offerId).toBe(second.offerId);

  // The last seller and the last property buy everything there is.
  await t.owner.query(
    `with bought as (
       insert into plan (name, price_paise, tax_percent, days, promises, refund_terms, active_from)
       values ('Order test', 100000, 18, 30, '{}', 'None', now()) returning id)
     insert into subscription (account_id, plan_id, terms_copy, starts_at, ends_at)
     select $1, id, '{}', now(), now() + interval '30 days' from bought`,
    [seller.id],
  );
  await t.owner.query(
    `insert into campaign (account_id, offer_id, is_project, area, budget_paise, status, starts_at, ends_at)
     values ($1, $2, false, '{}', 100000000, 'running', now(), now() + interval '30 days')`,
    [seller.id, few[1]!.offerId],
  );

  expect(await all()).toEqual(before.results);
  expect((await sellers()).items.map((item: { offerId: string }) => item.offerId)).toEqual(
    before.sellers.items.map((item: { offerId: string }) => item.offerId),
  );
});
