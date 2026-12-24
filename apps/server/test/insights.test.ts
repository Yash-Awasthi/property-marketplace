import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let viewer: Client;
const full = { id: "", offers: [] as string[] };
const few = { id: "", offers: [] as string[] };

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  viewer = await t.signIn("Price viewer");
  const fill = async (place: typeof full, code: string, longitude: number, count: number) => {
    const { rows } = await t.owner.query(
      `insert into locality (official_code, state_code, district, name_en, latitude, longitude, radius_km, search_keys)
       values ($1, 'CG', 'Raipur', $1, 21.8, $2, 5, $1) returning id`,
      [code, longitude],
    );
    place.id = rows[0].id;
    for (let i = 1; i <= count; i++) {
      const property = await make.home({
        localityId: place.id,
        latitude: 21.8 + i * 0.002,
        longitude,
        area: { value: 1000, unit: "sqft" },
      });
      const seller = await t.signIn(`${code} seller ${i}`);
      const made = await make.live(seller, { property, terms: { pricePaise: i * 1_000_000_0 } });
      place.offers.push(made.offerId);
    }
  };
  // The 11th and 12th are dear offers that get hidden and closed.
  await fill(full, "prices-full", 82.2, 12);
  await fill(few, "prices-few", 82.4, 2);
  await t.owner.query("update offer set status = 'paused' where id = $1", [full.offers[10]]);
  await t.owner.query("update offer set status = 'closed' where id = $1", [full.offers[11]]);
}, 180_000);
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const item = async (id: string) => {
  const { body } = await viewer.get("/prices?intent=sale&type=home");
  return body.items.find((row: { id: string }) => row.id === id);
};

test("percentiles of live offers only", async () => {
  // Offers 1 to 10 cost i * 10,000 paise for each square foot.
  expect(await item(full.id)).toMatchObject({ records: 10, low: 32_500, middle: 55_000, high: 77_500 });
});

test("under ten records gives no figures", async () => {
  expect(await item(few.id)).toMatchObject({ records: 2, low: null, middle: null, high: null });
});

test("an estimate multiplies the same rates by the area", async () => {
  const { body } = await viewer.get(`/estimate?locality=${full.id}&type=home&intent=sale&area=500`);
  expect(body).toEqual({
    records: 10,
    low: 16_250_000,
    middle: 27_500_000,
    high: 38_750_000,
    basis: "asking",
    unit: "paise",
    areaUnit: "sqft",
  });
});
