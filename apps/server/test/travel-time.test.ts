import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { switches } from "../src/settings.ts";
import { compareAddresses, type TravelSupplier, travelSupplier } from "../src/travel-time.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let propertyId: string;
let offerId: string;
const asked: unknown[] = [];

const supplier = (more: Partial<TravelSupplier> = {}): TravelSupplier => ({
  name: "stand-in",
  keepDays: 30,
  travel: async (ask) => {
    asked.push(ask);
    return { results: ask.to.map(() => (ask.way === "bus" ? null : { metres: 1200, minutes: 6 })) };
  },
  locate: async (ask) => {
    asked.push(ask);
    return { at: { latitude: 21.5, longitude: 81.7 } };
  },
  ...more,
});
const distances = async () => (await t.client().get(`/properties/${propertyId}/distances`)).body.items;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Seller of the plot");
  ({ propertyId, offerId } = await make.live(seller, { property: await make.plot("91/2") }));
  await t.owner.query(
    `insert into place (kind, name_en, latitude, longitude, source, seen_on)
     select 'school', 'Test school', latitude + 0.002, longitude, 'Open map', '2026-05-01' from property where id = $1`,
    [propertyId],
  );
}, 120_000);
afterAll(async () => {
  switches.travelTime = false;
  await make.stop();
  await t.stop();
});
beforeEach(() => {
  switches.travelTime = true;
  travelSupplier.use(supplier());
});

const school = async () => (await distances()).find((item: { nameEn: string }) => item.nameEn === "Test school");

test("each distance says how it was made, and the supplier hears only places", async () => {
  const item = await school();
  expect(item).toMatchObject({ source: "Open map", seenOn: "2026-05-01", metres: expect.any(Number) });
  expect(item.travel).toEqual([
    { way: "car", metres: 1200, minutes: 6, askedAt: expect.any(String) },
    { way: "two_wheeler", metres: 1200, minutes: 6, askedAt: expect.any(String) },
  ]);
  expect(Object.keys(asked[0] as object).sort()).toEqual(["from", "to", "way"]);
  const { from } = asked[0] as { from: number[] };
  expect(from).toEqual(from.map((value) => Number(value.toFixed(3))));
});

test("the nearest places come first, also when very many are near", async () => {
  await t.owner.query(
    `insert into place (kind, name_en, latitude, longitude, source)
     select 'bus', 'Far stop ' || n, latitude + 0.05 + n * 0.00001, longitude, 'Many stops'
     from property, generate_series(1, 2500) n where id = $1`,
    [propertyId],
  );
  await t.owner.query(
    `insert into place (kind, name_en, latitude, longitude, source)
     select 'bus', 'Near stop', latitude + 0.001, longitude, 'Many stops' from property where id = $1`,
    [propertyId],
  );
  const stops = (await distances()).filter((item: { kind: string }) => item.kind === "bus");
  expect(stops[0].nameEn).toBe("Near stop");
  await t.owner.query("delete from travel_time where place_id in (select id from place where source = 'Many stops')");
  await t.owner.query("delete from place where source = 'Many stops'");
});

test("a kept answer is used again, and one that is too old is asked for again", async () => {
  await distances();
  asked.length = 0;
  await distances();
  expect(asked).toEqual([]);
  await t.owner.query("update travel_time set ends_at = now() - interval '1 minute'");
  expect((await school()).travel).toHaveLength(2);
  expect(asked.length).toBeGreaterThan(0);
});

test("with the supplier down or off there are straight lines as before", async () => {
  await t.owner.query("delete from travel_time");
  const down = async () => {
    throw new Error("down");
  };
  travelSupplier.use(supplier({ travel: down }));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const item = await school();
  expect(item.metres).toBeGreaterThan(0);
  expect(item.travel).toBeUndefined();
  warn.mockRestore();
  switches.travelTime = false;
  travelSupplier.use(supplier());
  expect((await school()).travel).toBeUndefined();
});

test("the typed address is compared with the pin as a hint, and the hint ends", async () => {
  await t.owner.query(
    `insert into offer_check (offer_id, kind, result) values ($1, 'location', 'pending')
     on conflict (offer_id, kind) do update set result = 'pending'`,
    [offerId],
  );
  await t.owner.query("update offer set status = 'checking' where id = $1", [offerId]);
  asked.length = 0;
  await compareAddresses(make.worker);
  await compareAddresses(make.worker);
  expect(asked).toEqual([{ address: "Near the water tank, Shankar Nagar, Raipur, 492007" }]);
  const [reviewer] = await make.reviewers();
  const items = (await reviewer.get("/staff/queues/offers")).body.items;
  const row = items.find((item: { offerId: string }) => item.offerId === offerId);
  expect(row.hint.metres).toBeGreaterThan(1000);

  switches.travelTime = false;
  await t.owner.query(
    `update offer_check set hint = hint || '{"until": "2020-01-01T00:00:00Z"}' where hint is not null`,
  );
  await compareAddresses(make.worker);
  expect((await t.owner.query("select 1 from offer_check where hint is not null")).rowCount).toBe(0);
});

test("production refuses the stand-in", () => {
  expect(() => travelSupplier.pick({ NODE_ENV: "production", TRAVEL_TIME_SUPPLIER: "stand-in" })).toThrow();
});
