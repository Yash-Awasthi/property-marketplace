import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { measurePrices } from "../src/clock.ts";
import { settings } from "../src/settings.ts";
import { startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let localityId: string;
let shared: { propertyId: string; offerId: string };
let project: { propertyId: string; offerId: string };

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  // A place of its own keeps other test files out of these results.
  const { rows } = await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, radius_km, search_keys)
     values ('market-test', 'CG', 'Raipur', 'Marketpur', 21.7, 82.0, 5, 'mrktpr') returning id`,
  );
  localityId = rows[0].id;
  const at = (latitude: number) =>
    make.home({ localityId, latitude, longitude: 82.0, typedAddress: "Main road, Marketpur, Raipur" });
  const first = await t.signIn("Market seller");
  shared = await make.live(first, { property: await at(21.7) });
  const second = await t.signIn("Second seller");
  await make.live(second, { propertyId: shared.propertyId });
  project = await make.live(first, { property: await at(21.71) });
  await t.owner.query(
    `update property set type = 'project',
       details = details || '{"totalUnits": 96, "readyBy": "2099-06-30", "identity": {"reraNumber": "TEST-1"}}' where id = $1`,
    [project.propertyId],
  );
  // Two owners of one home freeze it until staff decide; here they have, for both.
  await t.owner.query(
    `update offer set status = 'live', authority_checked_at = coalesce(authority_checked_at, now()),
       rule_set_id = (select rule_set_id from offer where property_id = $1 and status = 'live' limit 1), published_at = coalesce(published_at, now()),
       availability_confirmed_at = coalesce(availability_confirmed_at, now()) where property_id = $1`,
    [shared.propertyId],
  );
  await t.owner.query("update property set status = 'open' where id = $1", [shared.propertyId]);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const get = (path: string) => t.client().get(path);
const listed = async () => (await get(`/search?locality=${localityId}`)).body.items;

test("cards carry at most five photos of all sellers, in order", async () => {
  await t.owner.query("update media set position = 10 - position where offer_id = $1", [shared.offerId]);
  const { rows } = await t.owner.query(
    `select m.variants from media m join offer o on o.id = m.offer_id
     where o.property_id = $1 and o.status = 'live' and m.kind = 'photo' and m.state = 'ready'
     order by m.position, m.id`,
    [shared.propertyId],
  );
  const card = (await listed()).find((item: { id: string }) => item.id === shared.propertyId);
  expect(rows).toHaveLength(6);
  expect(card.photoCount).toBe(6);
  expect(card.photos).toEqual(rows.slice(0, 5).map((row) => row.variants));
  expect(card.photo).toEqual(rows[0].variants);
});

test("a file sent by two sellers is shown and counted once", async () => {
  await t.owner.query(
    `update media set sha256 = (select sha256 from media where offer_id = $1 and kind = 'photo' order by id limit 1)
     where id = (select m.id from media m join offer o on o.id = m.offer_id
                 where o.property_id = $2 and o.id <> $1 and m.kind = 'photo' order by m.id limit 1)`,
    [shared.offerId, shared.propertyId],
  );
  const card = (await listed()).find((item: { id: string }) => item.id === shared.propertyId);
  expect(card.photoCount).toBe(5);
  const { media } = (await get(`/properties/${shared.propertyId}`)).body;
  expect(media).toHaveLength(5);
  expect(media[0]).not.toHaveProperty("sha256");
});

test("monthly prices count a home once and leave projects out", async () => {
  await measurePrices(make.worker);
  const { rows } = await t.owner.query("select type, record_count from locality_price where locality_id = $1", [
    localityId,
  ]);
  expect(rows).toEqual([{ type: "home", record_count: 1 }]);
});

test("a project has no price range", async () => {
  for (const path of [
    `/estimate?locality=${localityId}&type=project&intent=sale&area=1000`,
    "/prices?intent=sale&type=project",
  ])
    expect((await get(path)).status).toBe(400);
});

test("projects carry their RERA number", async () => {
  const reply = await get(`/projects?locality=${localityId}&ready=later`);
  expect(reply.body).toMatchObject({
    more: false,
    items: [{ id: project.propertyId, reraNumber: "TEST-1", readyBy: "2099-06-30", totalUnits: 96, builder: null }],
  });
  expect((await get(`/projects?locality=${localityId}&ready=now`)).body.items).toEqual([]);
});

test("an estimate counts a home with two sellers once and is refused under the least number of records", async () => {
  const reply = await get(`/estimate?locality=${localityId}&type=home&intent=sale&area=1000`);
  expect(reply.body).toEqual({
    records: 1,
    low: null,
    middle: null,
    high: null,
    basis: "asking",
    unit: "paise",
    areaUnit: "sqft",
    least: settings.trendMinimumRecords,
  });
  const rent = await get(`/estimate?locality=${localityId}&type=home&intent=rent&area=1000`);
  expect(rent.body).toMatchObject({ basis: "asking", unit: "paise_per_month" });
});

test("hidden properties and closed offers never appear", async () => {
  const home = async () => {
    const reply = await get("/home");
    expect(reply.status).toBe(200);
    return reply.body;
  };
  expect((await home()).localities).toContainEqual(expect.objectContaining({ id: localityId, count: 2 }));
  await t.owner.query("update property set status = 'frozen' where id = $1", [project.propertyId]);
  await t.owner.query("update offer set status = 'closed' where property_id = $1", [shared.propertyId]);
  // The numbers are kept for a minute. After it the next visit asks for new ones.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + settings.homeCountsSeconds * 1000 + 1 });
  try {
    await expect
      .poll(async () => (await home()).localities.map((row: { id: string }) => row.id), { timeout: 5000 })
      .not.toContain(localityId);
  } finally {
    vi.useRealTimers();
  }
  const after = await home();
  for (const id of [shared.propertyId, project.propertyId]) expect(JSON.stringify(after)).not.toContain(id);
  expect((await get(`/projects?locality=${localityId}`)).body.items).toEqual([]);
  expect((await get(`/estimate?locality=${localityId}&type=home&intent=sale&area=1000`)).body.records).toBe(0);
});
