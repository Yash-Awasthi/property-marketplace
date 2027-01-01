import { randomInt } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Client, startTest, type Test } from "../help.ts";
import { maker } from "../make.ts";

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

/** Degrees of latitude in one metre. */
const METRE = 1 / 111_320;
/** Known by its municipal number and not by its street, so that only place and size can liken it to other homes. */
const byNumber = async (more: object = {}) =>
  make.home({ identity: { municipalNumber: String(randomInt(1e9)) }, ...more });

async function draft(who: Client, property: object) {
  const made = await who.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property,
    terms: make.SALE,
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body as { id: string; propertyId: string };
}
async function move(who: Client, offerId: string, body: object) {
  return who.patch(`/offers/${offerId}/property`, body, await make.version(offerId));
}
const square = (at: { latitude: number; longitude: number }, size: number) => [
  [at.longitude - size, at.latitude - size],
  [at.longitude + size, at.latitude - size],
  [at.longitude + size, at.latitude + size],
  [at.longitude - size, at.latitude + size],
];
const pinOf = async (id: string) =>
  (await t.owner.query("select latitude, longitude, area_sqft::float8 as area from property where id = $1", [id]))
    .rows[0];
const decisions = async (id: string) =>
  (
    await t.owner.query(
      "select candidate_id as other, outcome, score::float8 as score from match_decision where property_id = $1",
      [id],
    )
  ).rows;

test("a pin moved onto another listing is asked about, and a yes to 'another place' reaches the reviewers", async () => {
  const there = await byNumber();
  const live = await make.live(await t.signIn("Listed first"), { property: there });
  const seller = await t.signIn("Moves the pin");
  const { id, propertyId } = await draft(seller, await make.home());
  const before = await pinOf(propertyId);
  const onto = { latitude: there.latitude, longitude: there.longitude };

  const asked = await move(seller, id, onto);
  expect(asked).toMatchObject({ status: 409, body: { code: "POSSIBLE_MATCH", candidates: [{ id: live.propertyId }] } });
  expect(await pinOf(propertyId)).toEqual(before);
  expect(await decisions(propertyId)).toEqual([]);

  await t.owner.query(
    "insert into offer_check (offer_id, kind, result) values ($1, 'duplicate', 'passed') on conflict do nothing",
    [id],
  );
  expect((await move(seller, id, { ...onto, different: true })).status).toBe(200);
  expect(await pinOf(propertyId)).toMatchObject(onto);
  expect(await decisions(propertyId)).toEqual([{ other: live.propertyId, outcome: "waiting", score: 1 }]);
  const { rows } = await t.owner.query("select 1 from offer_check where offer_id = $1 and kind = 'duplicate'", [id]);
  expect(rows).toEqual([]);

  // The pair is with the reviewers now, so the seller is not asked about it again.
  expect((await move(seller, id, { area: { value: 1410, unit: "sqft" } })).status).toBe(200);
  expect(await decisions(propertyId)).toHaveLength(1);
});

test.each([
  ["at the same spot", 0, 1400, true],
  ["40 metres away", 40, 1400, true],
  ["60 metres away", 60, 1400, false],
  ["at the same spot and almost as large", 0, 1530, true],
  ["at the same spot and much larger", 0, 1600, false],
])("a home %s is a possible match only when near and alike in size", async (_, metres, area, match) => {
  // An empty town, so that no other listing is near.
  const at = { latitude: 21.9, longitude: 81.2 + Math.random() };
  const { rows } = await t.owner.query(
    `insert into locality (official_code, state_code, district, name_en, latitude, longitude, search_keys)
     values (gen_random_uuid()::text, 'CG', 'Raipur', 'Emptytown', $1, $2, 'mpttn') returning id`,
    [at.latitude, at.longitude],
  );
  Object.assign(at, { localityId: rows[0].id });
  const first = await draft(await t.signIn("Was here"), await byNumber(at));
  const seller = await t.signIn("Comes near");
  const { id, propertyId } = await draft(seller, await make.home({ ...at, latitude: at.latitude - 0.01 }));
  const reply = await move(seller, id, {
    latitude: at.latitude + metres * METRE,
    longitude: at.longitude,
    area: { value: area, unit: "sqft" },
  });
  if (!match) {
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    expect(await decisions(propertyId)).toEqual([]);
    return;
  }
  // The other one is not public, so nothing is told about it but that it is there.
  expect(reply.body).toMatchObject({ code: "POSSIBLE_MATCH", candidates: [], hidden: 1 });
  expect(JSON.stringify(reply.body)).not.toContain(first.propertyId);
});

test("a property that was merged away is no match", async () => {
  const there = await byNumber();
  const gone = await draft(await t.signIn("Merged away"), there);
  const kept = await draft(await t.signIn("Kept"), await make.home());
  await t.owner.query("update property set status = 'merged', merged_into = $2 where id = $1", [
    gone.propertyId,
    kept.propertyId,
  ]);
  const seller = await t.signIn("Comes after");
  const { id } = await draft(seller, await make.home());
  expect((await move(seller, id, { latitude: there.latitude, longitude: there.longitude })).status).toBe(200);
});

test("a boundary drawn over another plot is asked about, whatever number was typed", async () => {
  // About 11 metres by 10, which is close to 1,250 square feet.
  const area = { value: 1250, unit: "sqft" };
  const one = await make.plot("501/1", { area });
  await draft(await t.signIn("Drew first"), { ...one, boundary: square(one, 0.00005) });
  const seller = await t.signIn("Draws over it");
  const { id, propertyId } = await draft(seller, await make.plot("502/9", { area }));
  const onto = { latitude: one.latitude, longitude: one.longitude };
  // The two numbers say that these are different plots, so the place alone is no question.
  expect((await move(seller, id, onto)).status).toBe(200);
  const drawn = await move(seller, id, { boundary: square(one, 0.00005) });
  expect(drawn.body).toMatchObject({ code: "POSSIBLE_MATCH", hidden: 1 });

  expect((await move(seller, id, { boundary: square(one, 0.00005), different: true })).status).toBe(200);
  expect(await decisions(propertyId)).toMatchObject([{ outcome: "waiting", score: 1 }]);
  expect((await move(seller, id, { boundary: null })).status).toBe(200);
  const { rows } = await t.owner.query("select boundary from property where id = $1", [propertyId]);
  expect(rows).toEqual([{ boundary: null }]);
});

test("an offer that waits for a check is looked at again after a correction, and a closed one takes none", async () => {
  const seller = await t.signIn("Waits for the paper");
  const { id } = await draft(seller, await make.home());
  await make.verify(seller);
  for (let i = 0; i < 3; i++) await make.photo(seller, id);
  await make.paper(seller, id);
  expect((await seller.post(`/offers/${id}/submit`)).status).toBe(200);
  expect(await make.statusOf(id)).toBe("checking");
  const changed = await move(seller, id, { typedAddress: "Lane 8, Shankar Nagar, Raipur" });
  expect(changed.body).toMatchObject({ status: "checking", typedAddress: "Lane 8, Shankar Nagar, Raipur" });

  expect((await seller.post(`/offers/${id}/close`, { reason: "withdrawn" })).status).toBe(200);
  expect((await move(seller, id, { typedAddress: "Lane 9, Shankar Nagar, Raipur" })).body.code).toBe("WRONG_STEP");
});

test("two corrections at once keep one, and the other is told", async () => {
  const seller = await t.signIn("Two windows");
  const { id, propertyId } = await draft(seller, await make.home());
  const version = await make.version(id);
  const replies = await Promise.all(
    [1500, 1600].map((value) =>
      seller
        .patch(`/offers/${id}/property`, { area: { value, unit: "sqft" } }, version)
        .then((reply) => [value, reply]),
    ),
  );
  const [saved] = replies.filter(([, reply]) => (reply as { status: number }).status === 200);
  expect(replies.map(([, reply]) => (reply as { status: number }).status).sort((a, b) => a - b)).toEqual([200, 409]);
  expect((await pinOf(propertyId)).area).toBe(saved![0]);
});

test("the seller gets a drawn boundary back as a shape, before and after a change of it", async () => {
  const seller = await t.signIn("Farah draws");
  const one = await byNumber();
  const drawn = square(one, 0.00005);
  const { id } = await draft(seller, { ...one, boundary: drawn, area: { value: 150.5, unit: "sqyd" } });
  // The size stays in the unit that was typed.
  expect((await seller.get(`/offers/${id}`)).body.details.area).toEqual({ value: 150.5, unit: "sqyd" });
  const shape = async () => (await seller.get(`/offers/${id}`)).body.boundaryGeojson;
  expect(await shape()).toEqual({ type: "Polygon", coordinates: [[...drawn, drawn[0]]] });
  expect((await move(seller, id, { boundary: null })).status).toBe(200);
  expect(await shape()).toBeNull();
});
