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
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

test("a correction to a public pin waits for a reviewer and stays in the history", async () => {
  const [reviewer] = await make.reviewers();
  const seller = await t.signIn("Corrector");
  const { propertyId } = await make.live(seller);
  const before = (await t.client().get(`/properties/${propertyId}`)).body.latitude;
  const asked = await seller.post(`/properties/${propertyId}/corrections`, {
    proposed: { latitude: before + 0.001 },
    reason: "The pin was on the neighbour's house",
  });
  expect((await t.client().get(`/properties/${propertyId}`)).body.latitude).toBe(before);
  await reviewer.post(`/staff/corrections/${asked.body.id}/decision`, { result: "passed", reason: "Matches the map" });
  expect((await t.client().get(`/properties/${propertyId}`)).body.latitude).toBeCloseTo(before + 0.001, 9);
  const { rows } = await t.owner.query("select changed_by from property_change where property_id = $1", [propertyId]);
  expect(rows[0].changed_by).toBe(reviewer.id);
});

test("staff photos from a visit carry a date and staff number, and the seller cannot change them", async () => {
  const [reviewer] = await make.reviewers();
  const at = new Date(Date.now() + 3_600_000).toISOString();
  const visit = await seller.post(`/offers/${offerId}/site-visits`, { at });
  const data = await picture();
  expect((await seller.post(`/staff/site-visits/${visit.body.id}/photos`, { bytes: data.length })).status).toBe(403);
  const made = await reviewer!.post(`/staff/site-visits/${visit.body.id}/photos`, { bytes: data.length });
  await make.upload(reviewer!, "media", made.body.id, data);
  await processMedia(make.worker, made.body.id);
  const { media } = (await t.client().get(`/properties/${propertyId}`)).body;
  const photo = media.find((item: { id: string }) => item.id === made.body.id);
  expect(photo.label).toMatch(/^Staff visit, .+ 20\d\d, staff [0-9a-f]{6}$/);
  expect((await seller.patch(`/media/${made.body.id}`, { label: "Mine" })).status).toBe(404);
  expect((await seller.delete(`/media/${made.body.id}`)).status).toBe(404);
});
