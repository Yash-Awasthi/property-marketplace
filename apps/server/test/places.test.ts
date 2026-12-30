import { afterAll, beforeAll, expect, test } from "vitest";
import { connect } from "../src/db.ts";
import { renewNameKeys } from "../src/name-keys.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";
import { DATABASE, PORT } from "./setup.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
let second: Client;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await t.signIn("Places admin");
  second = await t.signIn("Places approver");
  await t.makeStaff(admin.id, "admin");
  await t.makeStaff(second.id, "admin");
});
afterAll(async () => {
  await make.stop();
  await t.stop();
});

const why = "Official list of places";
const HEADER = "code,old_code,kind,state,district,name_en,name_hi,latitude,longitude,pin_codes,parent";
const file = (...lines: string[]) => [HEADER, ...lines].join("\n");
const send = (text: string, kind = "locality") =>
  admin.post("/staff/place-imports", { kind, fileName: "places.csv", file: text, reason: why });
const approve = (id: number, who = second) =>
  who.post(`/staff/place-imports/${id}`, { decision: "approved", reason: why });
const find = async (q: string) =>
  (await t.client().get(`/localities?q=${encodeURIComponent(q)}`)).body.items as {
    id: string;
    nameEn: string;
    kind: string;
  }[];
const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;

test("a listing is offered only places that can hold a property, and search looks inside a city", async () => {
  const find = async (more: string) =>
    (await t.client().get(`/localities?q=raipur${more}`)).body.items as { id: string; kind: string; nameEn: string }[];
  const city = (await find("")).find((item) => item.kind === "city" && item.nameEn === "Raipur")!;
  const forListing = await find("&listing=1");
  expect(forListing.map((item) => item.id)).toContain(city.id);
  expect(forListing.some((item) => item.kind === "state" || item.kind === "district")).toBe(false);

  const seller = await t.signIn("In the city");
  const home = await make.home();
  const { rows: district } = await t.owner.query("select id from locality where name_en = 'Raipur District'");
  const refused = await seller.post("/properties/match", { ...home, localityId: district[0].id });
  expect(refused.body.problems.localityId.code).toBe("place");
  const { propertyId } = await make.live(seller);
  const { rows } = await t.owner.query(
    "select 1 from property p join locality l on l.id = p.locality_id where p.id = $1 and l.parent_id = $2",
    [propertyId, city.id],
  );
  const ids = (await t.client().get(`/search?intent=sale&locality=${city.id}&sort=newest`)).body.items.map(
    (item: { id: string }) => item.id,
  );
  expect(ids.includes(propertyId)).toBe(rows.length === 1);
});

test("typing Raipur finds the city first, in both languages and with mistakes", async () => {
  for (const q of ["Raipur", "raipur", "रायपुर", "Raypur", "Raipr"]) {
    expect((await find(q))[0], q).toMatchObject({ nameEn: "Raipur", kind: "city" });
  }
  expect((await find("Raipur"))[1]?.nameEn).toBe("Raipur District");
  for (const q of [
    "Nava Raipur",
    "Naya Raipur",
    "नवा रायपुर",
    "नया रायपुर",
    "Nawa Raypur",
    "navaraipur",
    "naya raypur",
  ]) {
    expect((await find(q))[0]?.nameEn, q).toBe("Nava Raipur");
  }
});

test("the place list needs two letters, gives ten rows and may be kept for a moment", async () => {
  expect((await t.client().get("/localities?q=r")).status).toBe(400);
  const reply = await t.client().get("/localities?q=ra");
  expect(reply.body.items.length).toBeLessThanOrEqual(10);
  expect(reply.headers["cache-control"]).toBe("public, max-age=60");
});

test("a city counts the offers of the places inside it", async () => {
  await make.live(await t.signIn("City seller"));
  const [city] = await find("Raipur");
  expect((await t.client().get(`/localities/${city!.id}`)).body.live.sale).toBeGreaterThanOrEqual(1);
});

test("a file is tried first, added by a second person and can be taken back", async () => {
  const sent = await send(
    file(
      "od,,state,OD,,Odisha,ओडिशा,20.5,84.5,,",
      "od-khordha,,district,OD,Khordha,Khordha District,खोर्धा ज़िला,20.18,85.62,,od",
      "od-bbsr,,city,OD,Khordha,Bhubaneswar,भुवनेश्वर,20.29,85.82,,od-khordha",
      "od-saheed,,locality,OD,Khordha,Saheed Nagar,शहीद नगर,20.29,85.84,751007,od-bbsr",
    ),
  );
  expect(sent.status).toBe(201);
  expect(sent.body.counts).toEqual({ added: 4, changed: 0, same: 0 });
  expect((await find("Saheed Nagar")).map((place) => place.nameEn)).not.toContain("Saheed Nagar");
  expect((await approve(sent.body.id, admin)).body.code).toBe("SECOND_PERSON");
  expect((await approve(sent.body.id)).status).toBe(200);
  expect((await find("शहीद नगर"))[0]?.nameEn).toBe("Saheed Nagar");
  expect((await approve(sent.body.id)).body.code).toBe("WRONG_STEP");
  expect((await admin.post(`/staff/place-imports/${sent.body.id}/undo`, { reason: why })).status).toBe(200);
  expect((await find("Saheed Nagar")).map((place) => place.nameEn)).not.toContain("Saheed Nagar");
});

test("a line that is wrong is named, and nothing is kept", async () => {
  const before = await rows("select count(*) from place_import");
  const wrong = await send(file("od-x,,locality,OD,Khordha,X Nagar,,,85.8,12,nowhere"));
  expect(wrong.status).toBe(400);
  expect(wrong.body.lines.map((line: { column: string }) => line.column)).toContain("latitude");
  const orphan = await send(file("od-x,,locality,OD,Khordha,X Nagar,,20.2,85.8,,nowhere"));
  expect(orphan.body.lines).toEqual([expect.objectContaining({ line: 2, column: "parent" })]);
  expect(await rows("select count(*) from place_import")).toEqual(before);
});

const property = (localityId: string) =>
  rows(
    `insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft)
     values ('plot', 'OD', $1, 'Plot near the tank, Odisha', '751007', 20.3, 85.8, 'map', 1000) returning id`,
    [localityId],
  ).then(([row]) => row.id as string);

test("an import stays while a property uses its places", async () => {
  const sent = await send(file("od-used,,locality,OD,Khordha,Usedpada,,20.4,85.9,,"));
  await approve(sent.body.id);
  const [place] = await find("Usedpada");
  await property(place!.id);
  const undo = await admin.post(`/staff/place-imports/${sent.body.id}/undo`, { reason: why });
  expect(undo.body).toMatchObject({ code: "WRONG_STEP", because: "in_use" });
  expect(await find("Usedpada")).toHaveLength(1);
});

test("an official code replaces a provisional one, and the keys follow", async () => {
  const sent = await send(file("provisional-od-gaon,,locality,OD,Khordha,Keygaon,,20.6,85.7,,"));
  await approve(sent.body.id);
  const [place] = await find("Keygaon");
  const first = await property(place!.id);
  const other = await property(place!.id);
  await rows(
    `insert into property_identity (key, kind, property_id) values
     ('khasra|provisional-od-gaon|12', 'khasra', $1), ('khasra|provisional-od-gaon|13', 'khasra', $1),
     ('khasra|389001|12', 'khasra', $2)`,
    [first, other],
  );
  const replaced = await send(file("389001,provisional-od-gaon,locality,OD,Khordha,Keygaon,,20.6,85.7,,"));
  expect(replaced.body).toMatchObject({ codes: 1, clashes: [{ propertyId: first, otherId: other }] });
  expect((await approve(replaced.body.id)).body.clashes).toBe(1);
  expect(await rows("select official_code, provisional from locality where id = $1", [place!.id])).toEqual([
    { official_code: "389001", provisional: false },
  ]);
  const keys = await rows("select key from property_identity where property_id = $1 order by key", [first]);
  expect(keys.map((row) => row.key)).toEqual(["khasra|389001|13", "khasra|provisional-od-gaon|12"]);
});

test("landmarks are added the same way", async () => {
  const sent = await send(
    [
      "kind,name_en,name_hi,latitude,longitude,source",
      'school,"Unit 1 School, Bhubaneswar",,20.27,85.84,State list',
      "airport,Biju Patnaik Airport,,20.25,85.81,State list",
      "market,Unit 1 Market,,20.26,85.83,State list",
      "park,Ekamra Kanan,,20.3,85.81,State list",
    ].join("\n"),
    "landmark",
  );
  expect(sent.body.counts.added).toBe(4);
  await approve(sent.body.id);
  expect(await rows("select kind from place where source = 'State list' order by kind")).toEqual(
    ["airport", "market", "park", "school"].map((kind) => ({ kind })),
  );
});

test("twenty thousand places go in at once", { timeout: 180_000 }, async () => {
  const lines = Array.from(
    { length: 20_000 },
    (_, i) =>
      `bulk-${i},,locality,OD,Khordha,Bulkpur ${i},,${19 + (i % 100) / 100},${84 + Math.floor(i / 100) / 100},,`,
  );
  const sent = await send(file(...lines));
  expect(sent.body.counts.added).toBe(20_000);
  expect((await approve(sent.body.id)).status).toBe(200);
  expect(await rows("select count(*)::int as n from locality where official_code like 'bulk-%'")).toEqual([
    { n: 20_000 },
  ]);
  expect((await admin.post(`/staff/place-imports/${sent.body.id}/undo`, { reason: why })).status).toBe(200);
});

test("keys saved under an older reading of Hindi letters are made again", async () => {
  const name = "चाँपा";
  const [place] = await rows(
    `insert into locality (official_code, state_code, district, name_en, name_hi, latitude, longitude, search_keys)
     values ('OLD-KEYS', 'CG', 'Raipur', 'Zzhampa', $1, 21.4, 81.8, 'jmp knp') returning id`,
    [name],
  );
  const [property] = await rows(
    `insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft, details)
     values ('flat', 'CG', $1, 'Station Road, Champa', '492001', 21.4, 81.8, 'map', 900, $2) returning id`,
    [place.id, { identity: { building: name, unit: "301" } }],
  );
  await rows("insert into property_identity (property_id, kind, key) values ($1, 'unit', 'unit|OLD-KEYS|knp|||301')", [
    property.id,
  ]);
  const owner = connect(`postgres://owner:dev-only@localhost:${PORT}/${DATABASE}`, 1);
  await renewNameKeys(owner);
  await renewNameKeys(owner);
  await owner.destroy();
  expect(await rows("select search_keys from locality where id = $1", [place.id])).toEqual([
    { search_keys: "jmp cmp" },
  ]);
  expect(await rows("select key from property_identity where property_id = $1 order by key", [property.id])).toEqual([
    { key: "unit|OLD-KEYS|cmp|||301" },
    { key: "unit|OLD-KEYS|knp|||301" },
  ]);
  await rows("delete from property_identity where property_id = $1", [property.id]);
  await rows("delete from property where id = $1", [property.id]);
  await rows("delete from locality where id = $1", [place.id]);
});
