import { afterAll, beforeAll, expect, test } from "vitest";
import { processMedia } from "../../src/processing.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let offerId: string;
let propertyId: string;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Papers Seller");
  await make.verify(seller);
  ({ offerId, propertyId } = await make.live(seller));
  await sql(`update state_rule_set set rules = jsonb_set(rules, '{landChecks}', '"both"')`);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const sql = (text: string, values: unknown[] = []) => t.owner.query(text, values);

const factsOf = async (id: string) =>
  (
    await sql(
      `select latitude, longitude, area_sqft::float8 as area, location_from, private_unit, boundary_geojson,
         details -> 'area' as stated,
         array(select key from property_identity i where i.property_id = p.id order by key) as keys
       from property p where id = $1`,
      [id],
    )
  ).rows[0];

async function ask(who: Client, id: string, proposed: object) {
  const asked = await who.post(`/properties/${id}/corrections`, { proposed, reason: "The record is not right" });
  expect(asked.status).toBe(201);
  return asked.body.id as string;
}

async function decide(id: string, result = "passed") {
  const [reviewer] = await make.reviewers();
  return reviewer.post(`/staff/corrections/${id}/decision`, { result, reason: "Matches the map" });
}

test("a correction to a public pin waits for a reviewer and stays in the history", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await t.signIn("Corrector");
  const { propertyId } = await make.live(seller);
  const before = (await t.client().get(`/properties/${propertyId}`)).body.latitude;
  const id = await ask(seller, propertyId, { latitude: before + 0.0002 });
  expect((await t.client().get(`/properties/${propertyId}`)).body.latitude).toBe(before);
  expect((await decide(id)).status).toBe(200);
  expect((await t.client().get(`/properties/${propertyId}`)).body.latitude).toBeCloseTo(before + 0.0002, 9);
  const { rows } = await sql("select changed_by from property_change where property_id = $1", [propertyId]);
  expect(rows[0].changed_by).toBe(reviewer.id);
});

test("a correction passes the checks of a new listing", async () => {
  const seller = await t.signIn("Careless corrector");
  const { propertyId } = await make.live(seller);
  const before = await factsOf(propertyId);
  const { latitude: y, longitude: x } = before;
  const d = 0.0001;

  const crossed = await ask(seller, propertyId, {
    boundary: [
      [x - d, y - d],
      [x + d, y + d],
      [x + d, y - d],
      [x - d, y + d],
    ],
  });
  expect((await decide(crossed)).body.problems.boundary.code).toBe("boundary_crossed");

  const far = await ask(seller, propertyId, { latitude: y + 1 });
  expect((await decide(far)).body.code).toBe("PIN_FAR");

  const words = await ask(seller, propertyId, { typedAddress: "Lane 4, call 9876543210, Raipur" });
  expect((await decide(words)).body.problems.typedAddress.code).toBe("contact_details");

  expect(await factsOf(propertyId)).toEqual(before);
  // What cannot be applied can still be refused.
  expect((await decide(far, "failed")).status).toBe(200);
});

test("a correction stands when the seller proves their right later", async () => {
  const seller = await t.signIn("Corrected before the proof");
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
    terms: make.SALE,
  });
  const { propertyId, id: offerId } = made.body;
  const { latitude } = await factsOf(propertyId);
  const correction = await sql(
    "insert into property_correction (property_id, requested_by, proposed, reason) values ($1, $2, $3, 'By phone') returning id",
    [propertyId, seller.id, { latitude: latitude + 0.0002, bedrooms: 4, details: { facing: "e" } }],
  );
  expect((await decide(correction.rows[0].id)).status).toBe(200);

  await make.verify(seller);
  for (let i = 0; i < 3; i++) await make.photo(seller, offerId);
  const { id: paper } = await make.paper(seller, offerId);
  await seller.post(`/offers/${offerId}/submit`);
  await make.decidePaper(paper);
  expect(await make.statusOf(offerId)).toBe("live");
  const { rows } = await sql("select latitude, bedrooms, details ->> 'facing' as facing from property where id = $1", [
    propertyId,
  ]);
  expect(rows[0]).toEqual({ latitude: latitude + 0.0002, bedrooms: 4, facing: "e" });
  const used = await sql("select used_at from property_submission where property_id = $1", [propertyId]);
  expect(used.rows[0].used_at).not.toBeNull();
});

test("with two live offers both are checked again and both sellers are told", async () => {
  const owner = await t.signIn("Owner of two");
  const broker = await t.signIn("Broker of two");
  const first = await make.live(owner);
  const other = await make.live(broker, { propertyId: first.propertyId, role: "broker" });
  const before = await factsOf(first.propertyId);

  const id = await ask(owner, first.propertyId, { latitude: before.latitude + 0.0001, areaSqft: 1450 });
  expect((await decide(id)).status).toBe(200);

  const after = await factsOf(first.propertyId);
  expect(after).toMatchObject({ area: 1450, location_from: "map", stated: { value: 1450, unit: "sqft" } });
  expect(after.keys).toEqual(before.keys);
  expect(after.private_unit).toBe(before.private_unit);
  for (const offerId of [first.offerId, other.offerId]) expect(await make.statusOf(offerId)).toBe("live");
  for (const [who, template] of [
    [owner, "correction_passed"],
    [broker, "facts_changed"],
  ] as const) {
    const items = (await who.get("/me/notifications")).body.items;
    expect(items.map((item: { template: string }) => item.template)).toContain(template);
  }
});

test("a changed pin ends the visit and the call that saw the old one", async () => {
  const seller = await t.signIn("Plot corrector");
  const { offerId, propertyId, status } = await make.live(seller, { property: await make.plot("730/1") });
  expect(status).toBe("live");
  const before = await factsOf(propertyId);
  const id = await ask(seller, propertyId, { longitude: before.longitude + 0.0001 });
  expect((await decide(id)).status).toBe(200);
  expect(await make.statusOf(offerId)).toBe("checking");
  const { rows } = await sql(
    "select kind, result, reason from offer_check where offer_id = $1 and kind in ('live_video', 'site_visit') order by kind",
    [offerId],
  );
  expect(rows).toEqual([
    { kind: "live_video", result: "expired", reason: "ended" },
    { kind: "site_visit", result: "expired", reason: "ended" },
  ]);
});

test("staff photos from a visit carry a date, and the seller cannot change them", async () => {
  const [reviewer] = await make.reviewers();
  const visitId = await make.book(seller, offerId, "site-visits");
  const data = await picture();
  expect((await seller.post(`/staff/site-visits/${visitId}/photos`, { bytes: data.length })).status).toBe(403);
  const made = await reviewer.post(`/staff/site-visits/${visitId}/photos`, { bytes: data.length });
  await make.upload(reviewer, "media", made.body.id, data);
  await processMedia(make.worker, made.body.id);
  const { media } = (await t.client().get(`/properties/${propertyId}`)).body;
  const photo = media.find((item: { id: string }) => item.id === made.body.id);
  expect(photo.label).toMatch(/^Staff visit, .+ 20\d\d$/);
  expect((await seller.patch(`/media/${made.body.id}`, { label: "Mine" })).status).toBe(404);
  expect((await seller.delete(`/media/${made.body.id}`)).status).toBe(404);
});

test("the reviewer sees what the record says now for each proposed part", async () => {
  const [reviewer] = await make.reviewers();
  const person = await t.signIn("Proposes facts");
  const { propertyId: id } = await make.live(person);
  await sql('update property set bedrooms = 2, details = details || \'{"facing": "n"}\' where id = $1', [id]);
  const caseId = await ask(person, id, { bedrooms: 3, details: { facing: "e" } });
  const { items } = (await reviewer.get("/staff/queues/corrections")).body;
  const row = items.find((item: { id: string }) => item.id === caseId);
  expect(row).toMatchObject({
    bedrooms: 2,
    details: { facing: "n" },
    proposed: { bedrooms: 3, details: { facing: "e" } },
  });
  expect(row).toHaveProperty("boundaryGeojson");
});
