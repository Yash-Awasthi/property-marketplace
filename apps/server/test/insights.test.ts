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
  // The 11th and 12th are dear offers that get hidden and closed. Two copies of each other one make 30 records.
  await fill(full, "prices-full", 82.2, 12);
  await fill(few, "prices-few", 82.4, 2);
  for (const offerId of full.offers.slice(0, 10)) await copy(offerId, 2);
  await t.owner.query("update offer set status = 'paused' where id = $1", [full.offers[10]]);
  await t.owner.query("update offer set status = 'closed' where id = $1", [full.offers[11]]);
}, 180_000);
afterAll(async () => {
  await make.stop();
  await t.stop();
});

/** Copies of one live offer, each on its own copy of the property. */
const copy = (offerId: string, count: number) =>
  t.owner.query(
    `with source as (select * from offer where id = $1),
     places as (
       insert into property
       select (jsonb_populate_record(null::property, to_jsonb(p) || jsonb_build_object('id', uuidv7()))).*
       from property p, generate_series(1, $2::int) where p.id = (select property_id from source)
       returning id)
     insert into offer
     select (jsonb_populate_record(null::offer, to_jsonb(source) || jsonb_build_object('id', uuidv7(), 'property_id', places.id))).*
     from source, places`,
    [offerId, count],
  );

const item = async (id: string) => {
  const { body } = await viewer.get("/prices?intent=sale&type=home");
  return body.items.find((row: { id: string }) => row.id === id);
};

test("percentiles of live offers only", async () => {
  // Offers 1 to 10 cost i * 10,000 paise for each square foot.
  expect(await item(full.id)).toMatchObject({ records: 30, low: 30_000, middle: 55_000, high: 80_000 });
});

test("a place with two properties has a price too, and says that there are two", async () => {
  expect(await item(few.id)).toMatchObject({ records: 2, low: 12_500, middle: 15_000, high: 17_500 });
});

test("prices keep to one district", async () => {
  const { rows } = await t.owner.query(
    `insert into locality (official_code, kind, state_code, district, name_en, latitude, longitude, radius_km, search_keys)
     values ('d-1', 'district', 'CG', 'Raipur', 'Raipur District', 21.8, 82.2, 40, 'raipur'),
            ('d-2', 'district', 'CG', 'Korba', 'Korba District', 22.3, 82.7, 40, 'korba') returning id`,
  );
  const inside = async (id: string) => viewer.get(`/prices?intent=sale&type=home&district=${id}`);
  const ids = (await inside(rows[0].id)).body.items.map(({ id }: { id: string }) => id);
  expect(ids).toEqual(expect.arrayContaining([full.id, few.id]));
  expect((await inside(rows[1].id)).body.items).toEqual([]);
  // A place that is no district, and an address that is no id.
  expect((await inside(full.id)).status).toBe(404);
  expect((await inside("raipur")).status).toBe(400);
});

test("an estimate multiplies the same rates by the area", async () => {
  const { body } = await viewer.get(`/estimate?locality=${full.id}&type=home&intent=sale&area=500`);
  expect(body).toEqual({
    records: 30,
    least: 30,
    low: 15_000_000,
    middle: 27_500_000,
    high: 40_000_000,
    basis: "asking",
    unit: "paise",
    areaUnit: "sqft",
  });
});

test("a disputed property is in no figure", async () => {
  await t.owner.query(
    "update property set status = 'frozen' where id = (select property_id from offer where id = $1)",
    [full.offers[0]],
  );
  expect(await item(full.id)).toMatchObject({ records: 29, low: 30_000, middle: 60_000, high: 80_000 });
});
