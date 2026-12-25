import { afterAll, beforeAll, expect, test } from "vitest";
import { rebuildSearch } from "../../src/clock.ts";
import { addDemo } from "../../src/demo.ts";
import { env } from "../../src/env.ts";
import { filtersOff, switches } from "../../src/settings.ts";
import { startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";
import { DATABASE, PORT } from "../setup.ts";

let t: Test;
let make: ReturnType<typeof maker>;
const query = (text: string, values: unknown[] = []) => t.owner.query(text, values);
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  await addDemo(`postgres://owner:dev-only@localhost:${PORT}/${DATABASE}`, env.FILES_DIR);
  // Homes that differ in every fact, some without it.
  const { rows } = await query("select id from property order by id");
  for (const [at, { id }] of rows.entries()) {
    const facts = {
      ...(at % 5 && { furnishing: ["none", "part", "full"][at % 3] }),
      ...(at % 4 && { floor: at - 2 }),
      ...(at % 3 && { bathrooms: at % 6 }),
      ...(at % 2 && { parking: at % 4 }),
      ...(at % 7 && { facing: ["n", "ne", "e", "se", "s", "sw", "w", "nw"][at % 8] }),
      ...(at % 3 && { builtYear: new Date().getFullYear() - at * 2 }),
      ...(at % 5 === 1 && { readyBy: at % 2 ? "2099-01-01" : "2020-01-01" }),
    };
    await query("update property set bedrooms = $2, details = details || $3 where id = $1", [
      id,
      at % 7 || null,
      facts,
    ]);
  }
  await query("update offer set published_at = now() - (random() * 60) * interval '1 day' where status = 'live'");
  await query(
    "update offer set brokerage_paise = case when random() < 0.5 then 0 else 100000 end where price_paise is not null",
  );
  await rebuildSearch(make.worker);
});
afterAll(async () => {
  switches.searchRows = true;
  filtersOff.clear();
  await make.stop();
  await t.stop();
});

type Counts = Record<string, Record<string, number>>;
const get = async (path: string, filters: Record<string, string>) =>
  (await t.client().get(`${path}?${new URLSearchParams(filters)}`)).body;
const counts = async (filters: Record<string, string>) => (await get("/search/facets", filters)).counts as Counts;

const SEARCHES: Record<string, string>[] = [
  {},
  { intent: "rent" },
  { type: "home,flat" },
  { furnishing: "part,full" },
  { furnishing: "full", parking: "1" },
  { beds: "2,5", stage: "ready" },
  { maxPrice: "90000000000", noBrokerage: "1" },
  { seller: "owner", since: "30" },
  { box: "81.4,21.0,81.9,21.5", age: "20", floor: "ground,low" },
];

test("each number is what the search with that choice finds, from the rows and live", async () => {
  for (const filters of SEARCHES) {
    const answers = [];
    for (const fromRows of [true, false]) {
      switches.searchRows = fromRows;
      const found = await counts(filters);
      for (const [facet, choices] of Object.entries(found)) {
        for (const [choice, count] of Object.entries(choices)) {
          const { total } = await get("/search", { ...filters, [facet]: choice, limit: "1" });
          expect(count, JSON.stringify({ fromRows, ...filters, [facet]: choice })).toBe(total);
        }
      }
      answers.push(found);
    }
    for (const facet of Object.keys(answers[1]!)) {
      expect({ ...filters, [facet]: answers[0]![facet] }).toEqual({ ...filters, [facet]: answers[1]![facet] });
    }
  }
  switches.searchRows = true;
});

test("something is found and something left out by every choice", async () => {
  const [sale, rent] = [await counts({}), await counts({ intent: "rent" })];
  const all = (await get("/search", {})).total + (await get("/search", { intent: "rent" })).total;
  for (const [facet, choices] of Object.entries(sale)) {
    const sum = Object.keys(choices).reduce(
      (most, choice) => Math.max(most, choices[choice]! + rent[facet]![choice]!),
      0,
    );
    if (facet !== "seen") expect(sum, facet).toBeGreaterThan(0);
    expect(sum, facet).toBeLessThan(all);
  }
});

test("a place our staff saw is found, until that check ends", async () => {
  const seller = await t.signIn("Seen seller");
  const { offerId, propertyId } = await make.live(seller);
  await make.passLand(offerId);
  const seen = async () => {
    await rebuildAll();
    return (await get("/search", { seen: "1", limit: "50" })).items.map((item: { id: string }) => item.id);
  };
  expect(await seen()).toContain(propertyId);
  for (const table of ["site_visit", "live_video_check"]) {
    await query(`update ${table} set expires_at = now() - interval '1 minute' where offer_id = $1`, [offerId]);
  }
  expect(await seen()).not.toContain(propertyId);
});

async function rebuildAll() {
  await query("update system_run set details = '{}' where name = 'search-compare'");
  await rebuildSearch(make.worker);
}

test("a filter that is switched off is not offered and changes nothing", async () => {
  const before = (await get("/search", { furnishing: "full" })).total;
  filtersOff.add("furnishing");
  expect(await counts({})).not.toHaveProperty("furnishing");
  expect((await get("/search", { furnishing: "full" })).total).toBeGreaterThan(before);
  filtersOff.delete("furnishing");
});

test("choices that do not exist are refused with a reason", async () => {
  for (const filters of [{ beds: "9" }, { facing: "up" }, { since: "365" }, { religion: "any" }] as Record<
    string,
    string
  >[]) {
    expect((await t.client().get(`/search?${new URLSearchParams(filters)}`)).status).toBe(400);
  }
});

test("each filter can use an index", async () => {
  const { rows } = await query("select indexdef from pg_indexes where tablename = 'search_row'");
  const indexes = rows.map((row) => row.indexdef).join("\n");
  for (const column of ["marks", "built_year", "ready_by", "latest", "order_owner", "order_builder"]) {
    expect(indexes).toMatch(new RegExp(`\\b${column}\\b`));
  }
});
