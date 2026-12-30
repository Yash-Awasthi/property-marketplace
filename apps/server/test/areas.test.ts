import { afterAll, beforeAll, expect, test } from "vitest";
import { learnAreas } from "../src/clock.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let raipur: { id: string; latitude: number; longitude: number };
let admin: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  raipur = (
    await t.owner.query("select id, latitude, longitude from locality where name_en = 'Raipur' and kind = 'city'")
  ).rows[0];
  admin = await t.signIn("Areas admin");
  await t.makeStaff(admin.id, "admin");
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

/** A live listing of its own seller with this typed name, so many kilometres north of the middle of the city. */
async function listing(name: string, north = 0) {
  const { offerId, propertyId } = await make.live(await t.signIn("Area seller"));
  await t.owner.query(
    `update property set area_name = $2, latitude = $3, longitude = $4, updated_at = now(),
       locality_id = (select id from locality where name_en = 'Devendra Nagar') where id = $1`,
    [propertyId, name, raipur.latitude + north / 111.2, raipur.longitude],
  );
  return { offerId, propertyId };
}
const areaOf = async (propertyId: string) =>
  (await t.owner.query("select l.* from property p join locality l on l.id = p.area_id where p.id = $1", [propertyId]))
    .rows[0];

test("three sellers of one name make an area, whatever the spelling, and one wrong pin does not move it", async () => {
  const first = [await listing("Avanti Vihar", 8), await listing("avanti vihar", 8.2)];
  await learnAreas(make.worker);
  expect(await areaOf(first[0]!.propertyId)).toBeUndefined();

  const third = await listing("अवंति विहार", 8.1);
  await learnAreas(make.worker);
  const area = await areaOf(third.propertyId);
  expect(area).toMatchObject({ name_en: "Avanti Vihar", name_hi: "अवंति विहार", learned: true, parent_id: raipur.id });
  expect((await areaOf(first[0]!.propertyId)).id).toBe(area.id);
  expect(Math.abs(area.latitude - (raipur.latitude + 8.1 / 111.2))).toBeLessThan(0.002);

  const far = await listing("Avanti Vihar", 20);
  await learnAreas(make.worker);
  expect(await areaOf(far.propertyId)).toBeUndefined();
  const { rows } = await t.owner.query("select details from fraud_signal where kind = 'far_area' and offer_id = $1", [
    far.offerId,
  ]);
  expect(rows[0].details).toMatchObject({ area: "Avanti Vihar" });

  const { body } = await t.client().get(`/localities?q=avanti&city=${raipur.id}`);
  expect(body.items[0]).toMatchObject({ id: area.id, cityEn: "Raipur" });
  // What a second seller types is suggested from what the first ones typed.
  const names = await t.client().get(`/localities/${raipur.id}/areas?q=avan`);
  expect(names.body.items).toContain("Avanti Vihar");
});

test("a name that is a known locality joins it, and a second colony of the same name is told apart", async () => {
  const known = await listing("Shankarnagar", 0.5);
  const near = [await listing("Ashok Nagar", 1), await listing("Ashok Nagar", 1), await listing("Ashok Nagar", 1)];
  const away = [await listing("Ashok Nagar", -7), await listing("Ashok Nagar", -7), await listing("Ashok Nagar", -7)];
  await learnAreas(make.worker);
  expect((await areaOf(known.propertyId)).name_en).toBe("Shankar Nagar");
  const [one, two] = [await areaOf(near[0]!.propertyId), await areaOf(away[0]!.propertyId)];
  expect(one.id).not.toBe(two.id);
  const { body } = await t.client().get(`/search/words?q=ashok%20nagar&city=${raipur.id}`);
  expect(body.choices[0]).toMatchObject({ name: "ashok nagar", here: true });
  expect(body.choices[0].places).toHaveLength(2);
  for (const place of body.choices[0].places) expect(place.nearEn).toBeTruthy();
  expect(new Set(body.choices[0].places.map((place: { nearEn: string }) => place.nearEn)).size).toBe(2);
});

test("a joined area keeps its old address, its searches and its reviews", async () => {
  const [a, b, c] = [
    await listing("Daldal Seoni", 5),
    await listing("Daldal Seoni", 5),
    await listing("Daldal Seoni", 5),
  ];
  const [d, e, f] = [await listing("Dalda Siwni", 5), await listing("Dalda Siwni", 5), await listing("Dalda Siwni", 5)];
  await learnAreas(make.worker);
  const [stays, goes] = [await areaOf(a.propertyId), await areaOf(d.propertyId)];
  expect(goes.id).not.toBe(stays.id);
  const author = await t.signIn("Reviewer of both");
  await t.owner.query(
    `insert into locality_review (locality_id, author_id, water, power, noise, roads, safety, transport, body, lives, known_by)
     values ($1, $2, 3, 3, 3, 3, 3, 3, 'Quiet lanes and good water all year', 'now', 'own_word')`,
    [goes.id, author.id],
  );

  const refused = await admin.post(`/staff/areas/${stays.parent_id}/join`, { into: stays.id, reason: "Wrong kind" });
  expect(refused.status).toBe(404);
  const joined = await admin.post(`/staff/areas/${goes.id}/join`, {
    into: stays.id,
    reason: "One colony, two spellings",
  });
  expect(joined.status).toBe(200);
  expect((await t.client().get(`/localities/${goes.id}`)).body).toEqual({ movedTo: stays.id });
  const moved = await t.owner.query("select 1 from locality_review where locality_id = $1", [stays.id]);
  expect(moved.rowCount).toBe(1);

  for (const place of [stays.id, goes.id]) {
    const { body } = await t.client().get(`/search?locality=${place}`);
    const found = body.items.map((item: { id: string }) => item.id).sort();
    expect(found, place).toEqual([a, b, c, d, e, f].map((one) => one.propertyId).sort());
  }

  // The name is taken out again, and the next run gives it an area of its own.
  const apart = await admin.post(`/staff/areas/${stays.id}/separate`, { name: "Dalda Siwni", reason: "Two colonies" });
  expect(apart.status).toBe(200);
  await learnAreas(make.worker);
  expect((await areaOf(d.propertyId)).id).not.toBe(stays.id);
  const own = await admin.post(`/staff/areas/${stays.id}/separate`, { name: "Daldal Seoni", reason: "Its own name" });
  expect(own.status).toBe(409);
});

test("a seller may choose the city, and one property still has one key", async () => {
  const seller = await t.signIn("City seller");
  const { rows } = await t.owner.query("select id, latitude, longitude from locality where name_en = 'Kota'");
  const facts = await make.home({ localityId: raipur.id, latitude: rows[0].latitude, longitude: rows[0].longitude });
  const created = await seller.post("/offers", {
    intent: "sale",
    sellerRole: "owner",
    publicPlace: "1",
    property: { ...facts, areaName: "Mahavir Nagar" },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const saved = await t.owner.query(
    "select p.area_name, p.locality_id from property p join offer o on o.property_id = p.id where o.id = $1",
    [created.body.id],
  );
  expect(saved.rows[0]).toEqual({ area_name: "Mahavir Nagar", locality_id: rows[0].id });
  const other = await t.signIn("Locality seller");
  const match = await other.post("/properties/match", { ...facts, localityId: rows[0].id });
  expect(match.body.result).toBe("same");
});

test("the places around a city are part of it only when asked for", async () => {
  const nava = await make.live(await t.signIn("Nava seller"), {
    property: await make.home(await make.spot("Nava Raipur")),
  });
  const ids = async (more: string) =>
    (await t.client().get(`/search?locality=${raipur.id}&limit=50${more}`)).body.items?.map(
      (item: { id: string }) => item.id,
    );
  expect(await ids("")).not.toContain(nava.propertyId);
  expect((await t.client().get(`/search?locality=${raipur.id}&around=1`)).body).toHaveProperty("items");
  expect(await ids("&around=1")).toContain(nava.propertyId);

  const { rows } = await t.owner.query("select id from locality where name_en = 'Durg' and kind = 'city'");
  const change = await admin.put(`/staff/cities/${rows[0].id}/around`, {
    places: [raipur.id],
    reason: "They belong together",
  });
  expect(change.status).toBe(200);
  expect((await t.client().get(`/localities/${rows[0].id}`)).body.around).toMatchObject([{ nameEn: "Raipur" }]);
  const { body } = await t.client().get("/cities");
  const steps = (await t.client().get(`/place-steps?in=${rows[0].id}`)).body;
  expect(steps.above.at(-1)).toMatchObject({ id: rows[0].id, kind: "city" });
  for (const place of steps.items) expect(place.kind).toBe("locality");
  expect((await t.client().get("/place-steps")).body.above).toEqual([]);
  expect((await t.client().get("/place-steps?in=00000000-0000-4000-8000-000000000000")).status).toBe(404);
  expect(body.items[0].nameEn).toBe("Raipur");
});

test("a search that was not understood is kept without a number or a person", async () => {
  await t.client().get(`/search/words?q=${encodeURIComponent("zubble palace call 98765 43210")}&city=${raipur.id}`);
  const { body } = await admin.get("/staff/search-misses");
  const said = body.items.map((item: { said: string }) => item.said);
  expect(said).toContain("zubble palace call #");
  expect(JSON.stringify(said)).not.toContain("98765");
});
