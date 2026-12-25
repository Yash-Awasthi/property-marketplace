import { afterAll, beforeAll, expect, test } from "vitest";
import { addDemo } from "../../src/demo.ts";
import { env } from "../../src/env.ts";
import { search } from "../../src/modules/search.ts";
import { buildChanged, buildSearchRows, wordsOf } from "../../src/search-row.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";
import { PORT } from "../setup.ts";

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

test("the rows of all demonstration properties equal the live search", async () => {
  await addDemo(`postgres://owner:dev-only@localhost:${PORT}/marketplace`, env.FILES_DIR);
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

test("both spellings of a name have a word in common", () => {
  const both = (a: string, b: string) => wordsOf(a).some((word) => wordsOf(b).includes(word));
  expect(both("Shankar Nagar", "shankarnagar")).toBe(true);
  expect(both("Shankar Nagar", "शंकर नगर")).toBe(true);
  expect(both("Shankar Nagar", "Tatibandh")).toBe(false);
});
