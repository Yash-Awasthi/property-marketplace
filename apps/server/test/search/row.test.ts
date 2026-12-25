import { afterAll, beforeAll, expect, test } from "vitest";
import { buildSearch, rebuildSearch } from "../../src/clock.ts";
import { addDemo } from "../../src/demo.ts";
import { env } from "../../src/env.ts";
import { search } from "../../src/modules/search.ts";
import { buildChanged, buildSearchRows, wordsOf } from "../../src/search-row.ts";
import { switches } from "../../src/settings.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";
import { DATABASE, PORT } from "../setup.ts";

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

const empty = async () => {
  let taken = 1;
  while (taken) taken = await make.worker.transaction().execute((trx) => buildChanged(trx, 500));
};
const rowsOf = async (id: string) =>
  (await t.owner.query("select intent, low, high, sellers from search_row where property_id = $1", [id])).rows;

test("the rows of all demonstration properties equal the live search", { timeout: 90_000 }, async () => {
  await addDemo(`postgres://owner:dev-only@localhost:${PORT}/${DATABASE}`, env.FILES_DIR);
  await empty();
  for (const intent of ["sale", "rent"] as const) {
    const live = await search(t.db, { intent, sort: "best", within: 5 }, 500, 0);
    const { rows } = await t.owner.query(
      "select * from search_row where intent = $1 order by order_value desc, property_id desc",
      [intent],
    );
    expect(rows.map((row) => row.property_id)).toEqual(live.map((item) => item.id));
    for (const [index, item] of live.entries()) {
      const row = rows[index];
      expect({
        low: Number(row.low),
        high: Number(row.high),
        sellers: row.sellers,
        exact: row.exact_place,
        at: [row.longitude, row.latitude],
        frozen: row.frozen,
        offers: row.offers.length >= row.sellers,
      }).toEqual({
        low: Number(item.low),
        high: Number(item.high),
        sellers: item.sellers,
        exact: item.exactPlace,
        at: [item.longitude, item.latitude],
        frozen: item.frozen,
        offers: true,
      });
    }
  }
});

test("a new price and the end of the last offer reach the row", async () => {
  const seller = await t.signIn("Row Seller");
  await make.verify(seller);
  const { offerId, propertyId } = await make.live(seller);
  await empty();
  const [before] = await rowsOf(propertyId);
  expect(before.sellers).toBe(1);
  await t.owner.query("update offer set price_paise = price_paise + 100 where id = $1", [offerId]);
  await empty();
  expect(Number((await rowsOf(propertyId))[0].low)).toBe(Number(before.low) + 100);
  await seller.post(`/offers/${offerId}/close`, { reason: "sold" });
  await empty();
  expect(await rowsOf(propertyId)).toEqual([]);
  await make.worker.transaction().execute((trx) => buildSearchRows(trx, []));
});

/** How many random changes the rows are compared after, and how many are made before each comparison. */
const CHANGES = 10_000;
const AT_ONCE = 500;

/** The same changes in every run. */
let state = 7;
const random = (below: number) => {
  state = (state * 48_271) % 2_147_483_647;
  return state % below;
};

/** One change to what a row is made of. */
const CHANGE = [
  "update offer set price_paise = 100000 * (1 + $2) where id = $1",
  "update offer set status = case status when 'live' then 'paused' else 'live' end::offer_status where id = $1 and status in ('live', 'paused') and $2 >= 0",
  "update offer set availability_confirmed_at = now() - $2 * interval '1 minute' where id = $1",
  "update offer set published_at = now() - $2 * interval '1 minute' where id = $1",
  "update property set bedrooms = $2 % 6 where id = (select property_id from offer where id = $1)",
  "update property set area_sqft = 300 + $2 where id = (select property_id from offer where id = $1)",
  "update property set latitude = 21.2 + ($2 % 100) * 0.001 where id = (select property_id from offer where id = $1)",
  `update offer set public_place_agreed_at = case when $2 % 2 = 0 then now() end,
    public_place_text = case when $2 % 2 = 0 then 'yes' end where id = $1`,
  "update offer set brokerage_paise = 1000 * ($2 % 2) where id = $1",
  `update property set details = details || jsonb_build_object('furnishing', (array['none', 'part', 'full'])[1 + $2 % 3],
    'floor', $2 % 14, 'parking', $2 % 2, 'bathrooms', $2 % 6, 'builtYear', 2000 + $2 % 27)
    where id = (select property_id from offer where id = $1)`,
];

const SEARCHES: Record<string, string>[] = [
  {},
  { type: "home,flat", bedrooms: "2" },
  { maxPrice: "300000000" },
  { minPrice: "100000000", maxPrice: "400000000", seller: "owner" },
  { seller: "builder" },
  { minArea: "600", maxArea: "2000" },
  { words: "shankar nagar" },
  { near: "81.65,21.25", within: "6", maxPrice: "900000000" },
  { box: "81.6,21.2,81.7,21.3" },
  { intent: "rent", maxPrice: "2000000" },
  { seller: "owner" },
  { seller: "broker", furnishing: "part,full" },
  { noBrokerage: "1" },
  { noBrokerage: "1", seller: "owner", minPrice: "100000000" },
  { beds: "2,5", bathrooms: "2", floor: "low,middle", parking: "1" },
  { age: "10", since: "1", stage: "ready" },
];
const SORTS_ASKED = ["best", "newest", "price_low", "price_high", "area_low", "area_high"];

/** Everything a search answers, from the live query and from the rows. */
async function both(query: Record<string, string>) {
  const answers = [];
  for (const fromRows of [false, true]) {
    switches.searchRows = fromRows;
    const found = (await t.client().get(`/search?${new URLSearchParams(query)}`)).body;
    const map = (
      await t.client().get(`/search/map?${new URLSearchParams({ box: "81.5,21.1,81.8,21.4", ...query, zoom: "14" })}`)
    ).body;
    const points = map.items.map((item: { latitude: number; longitude: number }) => ({
      ...item,
      latitude: item.latitude.toFixed(6),
      longitude: item.longitude.toFixed(6),
    }));
    points.sort((a: object, b: object) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    answers.push({ items: found.items, total: found.total, relax: found.relax, points });
  }
  switches.searchRows = true;
  return answers as [(typeof answers)[number], (typeof answers)[number]];
}

test("the rows answer as the live search does after many random changes", { timeout: 600_000 }, async () => {
  await rebuildSearch(make.worker);
  const offers = (await t.owner.query("select id from offer where status = 'live' order by id")).rows;
  for (let done = 0; done < CHANGES; done += AT_ONCE) {
    for (let n = 0; n < AT_ONCE; n++) {
      await t.owner.query(CHANGE[random(CHANGE.length)]!, [offers[random(offers.length)]!.id, random(5000)]);
    }
    await buildSearch(make.worker, 60_000);
    const sort = SORTS_ASKED[(done / AT_ONCE) % SORTS_ASKED.length]!;
    for (const query of SEARCHES) {
      const [live, rows] = await both({ ...query, sort });
      expect(rows, JSON.stringify({ ...query, sort })).toEqual(live);
    }
  }
});

test("the link of a map group lists what the group counts", async () => {
  const { items } = (await t.client().get("/search/map?box=81.5,21.1,81.8,21.4&zoom=11")).body;
  for (const group of items) {
    expect((await t.client().get(`/search?box=${group.box}`)).body.total).toBe(group.count);
  }
});

test("when nothing fits, the filter that removes the most is named", async () => {
  // The random changes before may have paused every home.
  await t.owner.query("update offer set status = 'live' where status = 'paused'");
  await empty();
  const { body } = await t.client().get("/search?maxPrice=1&type=home");
  expect(body).toMatchObject({ total: 0, relax: { filter: "maxPrice" } });
  expect((await t.client().get("/search?words=zzzz")).body).toMatchObject({ total: 0, relax: { filter: "words" } });
});

test("a search in words is understood with the places of the database", async () => {
  const { body } = await t.client().get(`/search/words?q=${encodeURIComponent("शंकर नगर में 40 लाख तक 2 बीएचके")}`);
  const place = await t.owner.query("select id from locality where name_en = 'Shankar Nagar'");
  expect(body.filters).toEqual({ bedrooms: "2", maxPrice: "400000000", locality: place.rows[0].id });
  // SRC-02: the city, not the newer town whose name sounds like it.
  const city = await t.owner.query("select id from locality where name_en = 'Raipur' and kind = 'city'");
  expect((await t.client().get("/search/words?q=raipur")).body.filters).toEqual({ locality: city.rows[0].id });
});

test("the daily build of all rows names what was wrong and removes what should not be there", async () => {
  const seller = await t.signIn("Night Seller");
  await make.verify(seller);
  const wrong = await make.live(seller);
  const gone = await make.live(seller);
  await buildSearch(make.worker);
  await t.owner.query("update search_row set low = low - 1 where property_id = $1", [wrong.propertyId]);
  await t.owner.query("update offer set status = 'paused' where id = $1", [gone.offerId]);
  // As if the change had been lost.
  await t.owner.query("delete from search_change");
  await t.owner.query(
    `update system_run set details = details || '{"day": "2000-01-01"}' where name = 'search-compare'`,
  );
  await rebuildSearch(make.worker, 60_000, 7);
  const report = await t.owner.query("select details from system_run where name = 'search-compare'");
  expect(report.rows[0].details).toMatchObject({ done: true, different: 2, removed: 1 });
  expect(report.rows[0].details.ids.sort()).toEqual([wrong.propertyId, gone.propertyId].sort());
  expect(await rowsOf(gone.propertyId)).toEqual([]);
});

test("both spellings of a name have a word in common", () => {
  const both = (a: string, b: string) => wordsOf(a).some((word) => wordsOf(b).includes(word));
  expect(both("Shankar Nagar", "shankarnagar")).toBe(true);
  expect(both("Shankar Nagar", "शंकर नगर")).toBe(true);
  expect(both("Shankar Nagar", "Tatibandh")).toBe(false);
});
