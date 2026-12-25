import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { priceSource, takeRegisteredPrices } from "../src/registered-prices.ts";
import { switches } from "../src/settings.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let localityId: string;
let officialCode: string;

const row = (more: object = {}) => ({
  source: "Registration department",
  sourceDate: "2026-04-10",
  officialCode,
  type: "plot",
  periodFrom: "2026-01-01",
  periodTo: "2026-03-31",
  sales: 25,
  medianPaisePerSqft: 2_500_00,
  ...more,
});
async function take(...rows: object[]) {
  priceSource.use({ name: "stand-in", sums: async () => ({ rows }) });
  await takeRegisteredPrices(make.worker);
}
const shown = async () => (await t.client().get(`/localities/${localityId}/prices`)).body.registered;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  localityId = (await make.place()).id;
  const { rows } = await t.owner.query("select official_code from locality where id = $1", [localityId]);
  officialCode = rows[0].official_code;
}, 120_000);
afterAll(async () => {
  switches.registeredPrices = false;
  await make.stop();
  await t.stop();
});
beforeEach(async () => {
  switches.registeredPrices = true;
  await t.owner.query("delete from registered_price");
});

test("nine sales give no figure and are not kept", async () => {
  await take(row({ sales: 9 }));
  expect(await shown()).toEqual([]);
  expect((await t.owner.query("select 1 from registered_price")).rowCount).toBe(0);
});

test("ten sales are shown with source, date and number, apart from asking prices", async () => {
  await take(row({ sales: 10 }));
  const [item] = await shown();
  expect(item).toMatchObject({ sales: 10, source: "Registration department", sourceDate: "2026-04-10" });
  const body = (await t.client().get("/prices?intent=sale&type=plot")).body;
  expect(body.registered).toHaveLength(1);
  expect(JSON.stringify(body.items)).not.toContain("Registration department");
  expect((await t.client().get("/prices?intent=rent&type=plot")).body.registered).toBeUndefined();
});

test("a correction replaces the row", async () => {
  await take(row());
  await take(row({ medianPaisePerSqft: 2_600_00, sourceDate: "2026-05-01" }));
  const items = await shown();
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ medianPaisePerSqft: 2_600_00, sourceDate: "2026-05-01" });
  expect(items[0].correctedAt).toBeTruthy();
  // An older file does not take the newer one back.
  await take(row());
  expect((await shown())[0].medianPaisePerSqft).toBe(2_600_00);
});

test("a small correction shows the corrected figure", async () => {
  await take(row());
  await take(row({ sales: 24, medianPaisePerSqft: 2_700_00, sourceDate: "2026-05-01" }));
  expect(await shown()).toMatchObject([{ sales: 24, medianPaisePerSqft: 2_700_00, sourceDate: "2026-05-01" }]);
});

test("a correction to nine sales hides the figure until there are enough again", async () => {
  await take(row());
  await take(row({ sales: 9, medianPaisePerSqft: 2_700_00, sourceDate: "2026-05-01" }));
  expect(await shown()).toEqual([]);
  const kept = await t.owner.query("select median_paise_per_sqft::int as median from registered_price");
  expect(kept.rows).toEqual([{ median: 1 }]);
  await take(row({ sales: 30, medianPaisePerSqft: 2_800_00, sourceDate: "2026-06-01" }));
  expect(await shown()).toMatchObject([{ sales: 30, medianPaisePerSqft: 2_800_00 }]);
});

test("overlapping periods, which could be subtracted, are not taken", async () => {
  await take(row(), row({ periodTo: "2026-02-28", sales: 15 }), row({ source: "Other", sales: 27 }));
  expect((await shown()).map((item: { sales: number }) => item.sales)).toEqual([25]);
});

test("every place with a price is reached, by name and in pages, each with its newest period", async () => {
  await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, radius_km, search_keys)
     select 'paged-' || n, 'CG', 'Raipur', 'Paged ' || lpad((150 - n)::text, 3, '0'), 21, 81, 5, 'pgd'
     from generate_series(1, 120) n on conflict do nothing`,
  );
  await t.owner.query(
    `insert into registered_price (locality_id, type, period_from, period_to, source, sales, median_paise_per_sqft, source_date)
     select l.id, 'plot', p.starts::date, (p.starts::date + 89), 'Registration department', p.sales, 250000, '2026-07-01'
     from locality l cross join (values ('2026-01-01', 20), ('2026-04-01', 30)) p(starts, sales)
     where l.official_code like 'paged-%'`,
  );
  const page = async (number: number) =>
    (await t.client().get(`/prices?intent=sale&type=plot&page=${number}`)).body as {
      registered: { nameEn: string; sales: number }[];
      moreRegistered: boolean;
    };
  const [one, two] = [await page(1), await page(2)];
  expect([one.registered.length, one.moreRegistered, two.registered.length, two.moreRegistered]).toEqual([
    100,
    true,
    20,
    false,
  ]);
  const names = [...one.registered, ...two.registered].map((item) => item.nameEn);
  expect(new Set(names).size).toBe(120);
  expect(names).toEqual([...names].sort());
  expect([...one.registered, ...two.registered].every((item) => item.sales === 30)).toBe(true);
  expect((await page(3)).registered).toEqual([]);
  expect((await t.client().get("/prices?intent=sale&type=plot&page=0")).status).toBe(400);
});

test("switched off, nothing is read or shown", async () => {
  await take(row());
  switches.registeredPrices = false;
  expect(await shown()).toBeUndefined();
  await take(row({ periodFrom: "2025-01-01", periodTo: "2025-03-31" }));
  expect((await t.owner.query("select 1 from registered_price")).rowCount).toBe(1);
});

test("production refuses the stand-in", () => {
  expect(() => priceSource.pick({ NODE_ENV: "production", REGISTERED_PRICE_SOURCE: "stand-in" })).toThrow();
});
