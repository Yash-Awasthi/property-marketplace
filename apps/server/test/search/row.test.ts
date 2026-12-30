import { afterAll, beforeAll, expect, test } from "vitest";
import { buildSearch, rebuildSearch } from "../../src/clock.ts";
import { addDemo } from "../../src/demo.ts";
import { env } from "../../src/env.ts";
import { spellings } from "../../src/modules/search/filters.ts";
import { search } from "../../src/modules/search.ts";
import { buildChanged, buildSearchRows, wordsOf } from "../../src/search-row.ts";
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

test("when nothing has all the words, what lacks one of them is shown apart", { timeout: 90_000 }, async () => {
  await addDemo(`postgres://owner:dev-only@localhost:${PORT}/${DATABASE}`, env.FILES_DIR);
  await empty();
  const ask = async (words: string) => (await t.client().get(`/search?words=${encodeURIComponent(words)}`)).body;
  const all = await ask("shankar nagar");
  expect(all.total).toBeGreaterThan(0);
  expect(all.close).toEqual([]);
  const some = await ask("shankar nagar zzzz");
  expect(some).toMatchObject({ total: 0, items: [] });
  expect(some.close.map((one: { id: string }) => one.id)).toEqual(
    all.items.slice(0, 10).map((one: { id: string }) => one.id),
  );
  // Two of the three are missing, and one word alone has nothing to lack.
  expect((await ask("shankar yyyy zzzz")).close).toEqual([]);
  expect((await ask("zzzz")).close).toEqual([]);
  // The address cannot ask for it.
  expect((await t.client().get("/search?words=shankar%20zzzz&lacking=1")).body.total ?? 0).toBe(0);
});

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

test("the link of a map group lists what the group counts", async () => {
  const { items } = (await t.client().get("/search/map?box=81.5,21.1,81.8,21.4&zoom=11")).body;
  for (const group of items) {
    expect((await t.client().get(`/search?box=${group.box}`)).body.total).toBe(group.count);
  }
});

test("when nothing fits, the filter that removes the most is named", async () => {
  const { body } = await t.client().get("/search?maxPrice=1&type=home");
  expect(body).toMatchObject({ total: 0, relax: { filter: "maxPrice" } });
  expect((await t.client().get("/search?words=zzzz")).body).toMatchObject({ total: 0, relax: null });
});

test("a search in words is understood with the places of the database", async () => {
  const { body } = await t.client().get(`/search/words?q=${encodeURIComponent("शंकर नगर में 40 लाख तक 2 बीएचके")}`);
  const place = await t.owner.query("select id from locality where name_en = 'Shankar Nagar'");
  expect(body.filters).toEqual({ beds: "2", maxPrice: "400000000", locality: place.rows[0].id });
  // SRC-02: the city, not the newer town whose name sounds like it.
  const city = await t.owner.query("select id from locality where name_en = 'Raipur' and kind = 'city'");
  expect((await t.client().get("/search/words?q=raipur")).body.filters).toEqual({ locality: city.rows[0].id });
});

test("the daily build of all rows names what was wrong and removes what should not be there", async () => {
  const seller = await t.signIn("Night Seller");
  await make.verify(seller);
  const wrong = await make.live(seller);
  const gone = await make.live(seller);
  await rebuildSearch(make.worker);
  await buildSearch(make.worker);
  await t.owner.query("update search_row set low = low - 1 where property_id = $1", [wrong.propertyId]);
  // As if the change had been lost.
  await t.owner.query("alter table offer disable trigger offer_search");
  await t.owner.query("update offer set status = 'paused' where id = $1", [gone.offerId]);
  await t.owner.query("alter table offer enable trigger offer_search");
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

test("what a search asks for a name is among the words of the row, in either script and with short words", () => {
  for (const name of [
    "Shankar Nagar",
    "शंकर नगर",
    "House 12/A, E Block, आ गली",
    "Sector 7",
    "शक्\u200dति नगर",
    "ஆவடி 5",
  ]) {
    const row = wordsOf(name);
    expect(spellings(name).length, name).toBeGreaterThan(1);
    for (const word of spellings(name)) expect(row, name).toEqual(expect.arrayContaining(word));
  }
  // A word that has no sound of its own is asked as it is written.
  expect(spellings("E 7")).toEqual([["e"], ["7"]]);
});
