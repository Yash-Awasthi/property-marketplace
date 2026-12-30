import { afterAll, beforeAll, expect, test } from "vitest";
import { checkLandAppointments } from "../../src/clock/live-checks.ts";
import { processMedia } from "../../src/processing.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let reviewer: Client;
let second: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  [reviewer, second] = await make.reviewers();
  await t.owner.query(`update state_rule_set set rules = jsonb_set(rules, '{landChecks}', '"both"')`);
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const sql = (text: string, values: unknown[] = []) => t.owner.query(text, values);
let khasra = 0;

const notices = async (who: Client) =>
  (await who.get("/me/notifications")).body.items.map((item: { template: string }) => item.template) as string[];

async function staffPhoto(visitId: string) {
  const data = await picture();
  const made = await reviewer.post(`/staff/site-visits/${visitId}/photos`, { bytes: data.length });
  await make.upload(reviewer, "media", made.body.id, data);
  await processMedia(make.worker, made.body.id);
  return made.body.id as string;
}

/** What staff send from the spot, `north` metres from the pin. */
async function result(offerId: string, north = 0, more: object = {}) {
  const { rows } = await sql(
    "select p.latitude, p.longitude from offer o join property p on p.id = o.property_id where o.id = $1",
    [offerId],
  );
  return {
    result: "passed",
    reason: "Stood at the gate and walked the boundary",
    position: { latitude: rows[0].latitude + north / 111_320, longitude: rows[0].longitude, accuracyM: 8 },
    ...more,
  };
}

const complete = (visitId: string, body: object) => reviewer.post(`/staff/site-visits/${visitId}/complete`, body);

const locationOf = async (offerId: string) =>
  (await sql("select p.location_from from offer o join property p on p.id = o.property_id where o.id = $1", [offerId]))
    .rows[0].location_from as string;

/** A plot with a passed video call and an accepted visit. */
async function visited(name: string) {
  const seller = await t.signIn(name);
  const made = await make.live(seller, { property: await make.plot(`720/${++khasra}`), landChecks: false });
  await make.passVideo(seller, made.offerId);
  return { seller, ...made, visitId: await make.book(seller, made.offerId, "site-visits") };
}

test("a visit counts only with an accepted time, a position at the pin and two photos", async () => {
  const seller = await t.signIn("Proof seller");
  const { offerId } = await make.live(seller);
  const at = new Date(Date.now() + 3_600_000).toISOString();
  const asked = await seller.post(`/offers/${offerId}/site-visits`, { at });
  const id = asked.body.id;
  expect((await reviewer.post(`/staff/site-visits/${id}/photos`, { bytes: 10 })).body.code).toBe("WRONG_STEP");
  expect((await complete(id, await result(offerId))).body.code).toBe("WRONG_STEP");
  await reviewer.post(`/staff/site-visits/${id}/accept`, { at });

  const bare = await complete(id, await result(offerId, 0, { position: { latitude: 21, longitude: 81 } }));
  expect(Object.keys(bare.body.problems)).toEqual(["position.accuracyM"]);
  expect((await complete(id, await result(offerId))).body.problems.photos.code).toBe("too_few");
  await staffPhoto(id);
  const elsewhere = await staffPhoto(id);
  // A photo whose own place is far from the pin was not taken there.
  await sql(`update media set private_details = '{"latitude": 20, "longitude": 80}' where id = $1`, [elsewhere]);
  expect((await complete(id, await result(offerId))).body.problems.photos.code).toBe("too_few");
  await staffPhoto(id);

  // A building asks for 50 metres.
  expect((await complete(id, await result(offerId, 90))).body.problems.position.code).toBe("too_large");
  const vague = await result(offerId);
  const poor = await complete(id, { ...vague, position: { ...vague.position, accuracyM: 500 } });
  expect(poor.body.problems["position.accuracyM"].code).toBe("too_large");

  const done = await complete(id, await result(offerId, 20));
  expect(done.body).toMatchObject({ result: "passed", metresFromPin: 20, locationConfirmed: true });
  expect(await locationOf(offerId)).toBe("site_visit");
  const { rows } = await sql(
    `select result, note, accuracy_m::float8 as accuracy, expires_at > now() + interval '11 months' as year,
       jsonb_array_length(findings -> 'photos') as photos from site_visit where id = $1`,
    [id],
  );
  expect(rows[0]).toEqual({
    result: "passed",
    note: "Stood at the gate and walked the boundary",
    accuracy: 8,
    year: true,
    photos: 2,
  });
  expect((await complete(id, await result(offerId))).body.code).toBe("WRONG_STEP");
});

test("a refused visit keeps the land hidden and tells the seller why", async () => {
  const { seller, offerId, visitId } = await visited("Refused");
  const refused = await complete(visitId, await result(offerId, 0, { result: "failed", reason: "A wall crosses it" }));
  expect(refused.body).toMatchObject({ result: "failed", locationConfirmed: false, status: "checking" });
  expect(await notices(seller)).toContain("check_failed");
  const { rows } = await sql("select result, reason from offer_check where offer_id = $1 and kind = 'site_visit'", [
    offerId,
  ]);
  expect(rows[0]).toEqual({ result: "failed", reason: "visit_failed" });
  expect(await locationOf(offerId)).toBe("map");
});

test("a visit that has ended takes the land out of public view, and a refused renewal ends a pass", async () => {
  const { offerId, visitId } = await visited("Ended");
  for (let i = 0; i < 2; i++) await staffPhoto(visitId);
  // Land allows 200 metres.
  expect((await complete(visitId, await result(offerId, 150))).body.status).toBe("live");

  for (const table of ["site_visit", "offer_check"]) {
    const only = table === "offer_check" ? " and kind = 'site_visit'" : "";
    await sql(`update ${table} set expires_at = now() - interval '1 minute' where offer_id = $1${only}`, [offerId]);
  }
  await checkLandAppointments(make.worker);
  expect(await make.statusOf(offerId)).toBe("checking");

  const renewed = await visited("Renewal");
  for (let i = 0; i < 2; i++) await staffPhoto(renewed.visitId);
  await complete(renewed.visitId, await result(renewed.offerId));
  await sql("update site_visit set expires_at = now() + interval '20 days' where offer_id = $1", [renewed.offerId]);
  const next = await make.book(renewed.seller, renewed.offerId, "site-visits");
  const no = await result(renewed.offerId, 0, { result: "failed", reason: "Somebody else farms it" });
  expect((await complete(next, no)).body.status).toBe("checking");
});

test("a position typed by hand needs a second person", async () => {
  const { offerId, visitId } = await visited("Typed");
  for (let i = 0; i < 2; i++) await staffPhoto(visitId);
  const body = await result(offerId);
  const typed = {
    ...body,
    position: { latitude: body.position.latitude, longitude: body.position.longitude, typed: true },
  };
  const first = await complete(visitId, typed);
  expect(first.body).toMatchObject({ result: "pending", secondPerson: true });
  expect(await make.statusOf(offerId)).toBe("checking");
  expect((await second.get(`/staff/site-visits/${visitId}/waiting`)).body.waiting.staffId).toBe(reviewer.id);

  const confirm = { decision: "approved", reason: "Photos show the same place" };
  expect((await reviewer.post(`/staff/site-visits/${visitId}/confirm`, confirm)).body.code).toBe("SECOND_PERSON");
  expect((await second.post(`/staff/site-visits/${visitId}/confirm`, confirm)).body.status).toBe("live");
  const { rows } = await sql("select staff_id, findings ->> 'confirmedBy' as by from site_visit where id = $1", [
    visitId,
  ]);
  expect(rows[0]).toEqual({ staff_id: reviewer.id, by: second.id });
});
