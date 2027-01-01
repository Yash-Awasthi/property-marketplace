import { afterAll, beforeAll, expect, test } from "vitest";
import { MOST_ROWS } from "../../src/place-file.ts";
import { type Client, startTest, type Test } from "../help.ts";

let t: Test;
let admin: Client;
let second: Client;

beforeAll(async () => {
  t = await startTest();
  admin = await t.signIn("Places admin");
  second = await t.signIn("Places approver");
  for (const person of [admin, second]) await t.makeStaff(person.id, "admin");
});
afterAll(() => t.stop());

const why = "Official list of places";
interface Row {
  code: string;
  old?: string;
  kind?: string;
  state?: string;
  name: string;
  hi?: string;
  aliases?: string;
  at?: [number, number];
  radius?: string;
  pins?: string;
  parent?: string;
}
const HEADER =
  "code,old_code,kind,state,district,tehsil,name_en,name_hi,aliases,latitude,longitude,radius_km,pin_codes,parent";
const line = ({ code, old = "", kind = "locality", state = "OD", name, at = [20.3, 85.8], ...row }: Row) =>
  [code, old, kind, state, "Khordha", "", name, row.hi, row.aliases, ...at, row.radius, row.pins, row.parent].join();
const propose = (kind: string, file: string, who = admin) =>
  who.post("/staff/place-imports", { kind, fileName: "places.csv", file, reason: why });
const send = (...rows: Row[]) => propose("locality", [HEADER, ...rows.map(line)].join("\n"));
const answer = (id: number, decision: string, who = second) =>
  who.post(`/staff/place-imports/${id}`, { decision, reason: why });
const undo = (id: number) => admin.post(`/staff/place-imports/${id}/undo`, { reason: why });
/** Proposed by one administrator and approved by the other. */
const add = async (...rows: Row[]) => {
  const sent = await send(...rows);
  expect(sent.status, JSON.stringify(sent.body)).toBe(201);
  expect((await answer(sent.body.id, "approved")).status).toBe(200);
  return sent.body.id as number;
};
const rows = async (text: string, values: unknown[] = []) => (await t.owner.query(text, values)).rows;
const place = async (code: string) =>
  (
    await rows(
      `select l.name_en as name, l.name_hi as hi, l.aliases, l.radius_km::float8 as radius, l.pin_codes as pins,
         p.official_code as parent from locality l left join locality p on p.id = l.parent_id
       where l.official_code = $1`,
      [code],
    )
  )[0];
const imports = async () => (await rows("select count(*)::int as n from place_import"))[0].n as number;

/** The file is refused with this one problem, and nothing is kept of it. */
async function wrong(sending: () => Promise<{ status: number; body: { lines: unknown } }>, problem: object) {
  const before = await imports();
  const reply = await sending();
  expect(reply.status).toBe(400);
  expect(reply.body.lines).toEqual([expect.objectContaining(problem)]);
  expect(await imports()).toBe(before);
}

test("a code stands once in a file", async () => {
  await wrong(() => send({ code: "twice", name: "Ektala" }, { code: "twice", name: "Dotala" }), {
    line: 3,
    column: "code",
  });
});

test("only a provisional code is replaced, once, by a code that is free", async () => {
  await add({ code: "provisional-r1", name: "Rasulpur" }, { code: "taken-r2", name: "Kalapada" });
  await wrong(
    () =>
      send(
        { code: "new-r1", old: "provisional-r1", name: "Rasulpur" },
        { code: "new-r2", old: "provisional-r1", name: "Rasulgaon" },
      ),
    { line: 3, column: "old_code", message: "This old code is twice in the file" },
  );
  await wrong(() => send({ code: "taken-r2", old: "provisional-r1", name: "Rasulpur" }), {
    line: 2,
    column: "code",
    message: "Another place already has this code",
  });
  await wrong(() => send({ code: "new-r3", old: "taken-r2", name: "Kalapada" }), {
    column: "old_code",
    message: "Only a provisional code is replaced",
  });
  await wrong(() => send({ code: "new-r4", old: "never-was", name: "Nowhere" }), {
    column: "old_code",
    message: "No place has this old code",
  });
  await wrong(
    () =>
      send(
        { code: "new-r5", old: "provisional-r1", name: "Rasulpur" },
        { code: "provisional-r1", name: "Rasulpur Again" },
      ),
    { line: 3, column: "code", message: "This code is being replaced by another row" },
  );
});

test("a place inside one whose code is replaced stays inside it", async () => {
  await add(
    { code: "provisional-town", kind: "city", name: "Jatni" },
    { code: "ward-1", name: "Jatni Ward", parent: "provisional-town" },
  );
  await add(
    { code: "town-1", old: "provisional-town", kind: "city", name: "Jatni" },
    { code: "ward-1", name: "Jatni Ward" },
  );
  expect((await place("ward-1")).parent).toBe("town-1");
  expect(await place("provisional-town")).toBeUndefined();
});

test("the same replacement approved twice changes nothing the second time", async () => {
  await add({ code: "provisional-same", name: "Balianta" });
  const file = { code: "same-1", old: "provisional-same", name: "Balianta" };
  const [one, two] = [await send(file), await send(file)];
  expect((await answer(one.body.id, "approved")).body.counts).toEqual({ added: 0, changed: 1, same: 0 });
  expect((await answer(two.body.id, "approved")).body.counts).toEqual({ added: 0, changed: 0, same: 1 });
});

test("a file is compared again when it is approved", async () => {
  await add({ code: "provisional-late", name: "Pipili" });
  const stale = await send({ code: "late-1", old: "provisional-late", name: "Pipili" });
  await add({ code: "late-1", name: "Another Pipili", at: [21.5, 86.5] });
  const reply = await answer(stale.body.id, "approved");
  expect(reply.status).toBe(400);
  expect(reply.body.lines).toEqual([expect.objectContaining({ column: "code" })]);
  expect((await place("provisional-late")).name).toBe("Pipili");
});

test("a place lies only inside a larger one of its own state", async () => {
  await add(
    { code: "city-p", kind: "city", name: "Cuttack" },
    { code: "area-p", name: "Bidanasi" },
    { code: "city-other", kind: "city", state: "CG", name: "Raigarh" },
  );
  const inside = "A place lies only inside a larger one";
  await wrong(() => send({ code: "x-1", name: "Inside A Locality", parent: "area-p" }), { message: inside });
  await wrong(() => send({ code: "x-2", kind: "city", name: "City In City", parent: "city-p" }), { message: inside });
  await wrong(() => send({ code: "x-3", name: "Inside Itself", parent: "x-3" }), { message: inside });
  await wrong(() => send({ code: "x-4", name: "Over The Border", parent: "city-other" }), {
    column: "parent",
    message: "The larger place is in another state",
  });
});

test("a place that holds a property stays in its state", async () => {
  await add({ code: "held", name: "Heldpur" });
  await rows(
    `insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft)
     select 'plot', 'OD', id, 'Plot near the tank, Odisha', '751007', 20.3, 85.8, 'map', 1000
     from locality where official_code = 'held'`,
  );
  await wrong(() => send({ code: "held", state: "CG", name: "Heldpur" }), { line: 2, column: "state" });
  // Any other change is fine.
  expect((await send({ code: "held", name: "Heldpur New" })).body.counts).toEqual({ added: 0, changed: 1, same: 0 });
});

test("an empty cell leaves what is known, and a filled one changes it", async () => {
  await add({
    code: "full",
    name: "Nayapalli",
    hi: "नयापल्ली",
    aliases: "Naya Palli|New Palli",
    radius: "2.5",
    pins: "751012|751015",
  });
  const known = await place("full");
  expect(known).toMatchObject({ aliases: ["Naya Palli", "New Palli"], radius: 2.5, pins: ["751012", "751015"] });
  expect((await send({ code: "full", name: "Nayapalli" })).body.counts).toEqual({ added: 0, changed: 0, same: 1 });
  await add({ code: "full", name: "Nayapalli", pins: "751013" });
  expect(await place("full")).toEqual({ ...known, pins: ["751013"] });
});

test("a new place that sounds like a known one is pointed out", async () => {
  await add({ code: "sound-1", name: "Chandrasekharpur" });
  const sent = await send({ code: "sound-2", name: "Chandrashekharpur" }, { code: "sound-3", name: "Patia" });
  expect(sent.body.similar).toEqual([{ line: 2, code: "sound-2", nameEn: "Chandrashekharpur", existing: "sound-1" }]);
  expect(sent.body.counts.added).toBe(2);
});

test("a refused file adds nothing and is over, also for the one who sent it", async () => {
  const sent = await send({ code: "refused-1", name: "Refusedpur" });
  expect((await answer(sent.body.id, "refused", admin)).body).toEqual({ decision: "refused" });
  expect((await answer(sent.body.id, "approved")).body.code).toBe("WRONG_STEP");
  expect((await undo(sent.body.id)).body.code).toBe("WRONG_STEP");
  expect(await place("refused-1")).toBeUndefined();
});

test("two administrators who approve at once add a file once", async () => {
  const third = await t.signIn("Places third");
  await t.makeStaff(third.id, "admin");
  const sent = await send({ code: "race-1", name: "Racepur" });
  const replies = await Promise.all([second, third, second].map((who) => answer(sent.body.id, "approved", who)));
  expect(replies.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([200, 409, 409]);
  expect(await rows("select count(*)::int as n from locality where official_code = 'race-1'")).toEqual([{ n: 1 }]);
});

test("taking a file back brings the old values again", async () => {
  await add(
    { code: "back-city", kind: "city", name: "Puri" },
    { code: "back", name: "Oldname", hi: "पुराना", pins: "752001" },
  );
  const before = await place("back");
  const id = await add(
    { code: "back", name: "Newname", pins: "752002", parent: "back-city" },
    { code: "back-new", name: "Brandnew", parent: "back-city" },
  );
  expect(await place("back")).toMatchObject({ name: "Newname", parent: "back-city", pins: ["752002"] });
  expect((await undo(id)).body).toEqual({ undone: true });
  expect(await place("back")).toEqual(before);
  expect(await place("back-new")).toBeUndefined();
  expect((await undo(id)).body.code).toBe("WRONG_STEP");
});

test("a file stays while a later one builds on it", async () => {
  const first = await add({ code: "layer", name: "Layer One" });
  const change = await add({ code: "layer", name: "Layer Two" });
  const later = await add({ code: "layer", name: "Layer Three" });
  expect((await undo(change)).body).toMatchObject({ code: "WRONG_STEP", because: "changed_later" });
  expect((await undo(later)).status).toBe(200);
  expect((await undo(change)).status).toBe(200);
  expect((await place("layer")).name).toBe("Layer One");

  const town = await add({ code: "layer-town", kind: "city", name: "Layertown" });
  const child = await add({ code: "layer-child", name: "Layerchild", parent: "layer-town" });
  expect((await undo(town)).body).toMatchObject({ code: "WRONG_STEP", because: "in_use" });
  for (const id of [child, town, first]) expect((await undo(id)).status, String(id)).toBe(200);
  expect(await place("layer")).toBeUndefined();
});

test("the list and the page of a file show who did what", async () => {
  const id = await add({ code: "shown", name: "Shownpur" });
  const [first] = (await admin.get("/staff/place-imports")).body.items;
  expect(first).toMatchObject({
    id,
    kind: "locality",
    fileName: "places.csv",
    requestedBy: admin.id,
    approvedBy: second.id,
    refusedAt: null,
    undoneAt: null,
    counts: { added: 1, changed: 0, same: 0 },
  });
  const page = await admin.get(`/staff/place-imports/${id}`);
  expect(page.body.differences).toMatchObject({
    added: [{ code: "shown", nameEn: "Shownpur" }],
    changed: [],
    codes: 0,
  });
  expect(page.body).not.toHaveProperty("rows");
  expect((await admin.get("/staff/place-imports/999999")).body.code).toBe("NOT_FOUND");
  for (const reply of [await answer(999_999, "approved"), await undo(999_999)]) {
    expect(reply.body.code).toBe("WRONG_STEP");
  }
});

const landmarks = (...lines: string[]) =>
  propose("landmark", ["kind,name_en,name_hi,latitude,longitude,source,licence,seen_on", ...lines].join("\n"));
const landmark = async (name: string) =>
  rows(
    `select latitude, longitude, source, licence, seen_on::text as seen from place where name_en = $1 order by latitude`,
    [name],
  );

test("a landmark near one of its name and kind is that one, and farther away it is another", async () => {
  const first = await landmarks("bus,Baramunda Stand,,20.27,85.79,State list,Open data,2026-01-05");
  await answer(first.body.id, "approved");
  // The same kind and place, without the columns that may be left empty.
  const same = await landmarks("bus,Baramunda Stand,,20.27,85.79,State list,,");
  expect(same.body.counts).toEqual({ added: 0, changed: 0, same: 1 });
  const mixed = await landmarks(
    "bus,baramunda stand,,20.275,85.79,Newer list,,",
    "bus,Baramunda Stand,,20.4,85.79,Newer list,,",
    "rail,Baramunda Stand,,20.27,85.79,Newer list,,",
  );
  expect(mixed.body.counts).toEqual({ added: 2, changed: 1, same: 0 });
  expect((await answer(mixed.body.id, "approved")).status).toBe(200);
  expect(await landmark("baramunda stand")).toEqual([
    { latitude: 20.275, longitude: 85.79, source: "Newer list", licence: "Open data", seen: "2026-01-05" },
  ]);
  expect(await landmark("Baramunda Stand")).toHaveLength(2);
  expect((await undo(mixed.body.id)).status).toBe(200);
  expect(await landmark("Baramunda Stand")).toEqual([
    { latitude: 20.27, longitude: 85.79, source: "State list", licence: "Open data", seen: "2026-01-05" },
  ]);
});

test("a landmark stands once in a file", async () => {
  const twice = { line: 3, column: "name_en", message: "This landmark is twice in the file" };
  const stand = "park,Nandankanan,,20.39,85.82,State list,,";
  await wrong(() => landmarks(stand, stand), twice);
  await answer((await landmarks(stand)).body.id, "approved");
  await wrong(() => landmarks(stand, "park,Nandankanan,,20.391,85.821,State list,,"), twice);
});

test("a file without its columns, without rows or with too many is refused before it is read", async () => {
  const raw = (file: string) => () => propose("locality", file);
  await wrong(raw("code,name_en\nx,Xpur"), {
    line: 1,
    column: "kind,state,district,latitude,longitude",
    message: "Columns are missing",
  });
  await wrong(raw(HEADER), { line: 1, column: "file" });
  await wrong(raw(`${HEADER}\n${",".repeat(13)}\n\n`), { line: 1, column: "file" });
  const row = line({ code: "x", name: "Xpur" });
  await wrong(raw([HEADER, ...Array.from({ length: MOST_ROWS + 1 }, () => row)].join("\n")), {
    line: 1,
    column: "file",
  });
});

test("a file is read as spreadsheets write it", async () => {
  // A mark at its start, Windows line ends, an empty line, quotes and columns in another order.
  const text = [
    "\uFEFFname_en,code,kind,state,district,longitude,latitude,aliases",
    '"Unit 4, ""Bhoi"" Nagar",sheet-1,locality,OD,Khordha,85.83,20.29,"Bhoinagar| |Unit IV"',
    ",,,,,,,",
    "Jharpada,sheet-2,locality,OD,Khordha,85.86,20.28,",
  ].join("\r\n");
  const sent = await propose("locality", text);
  expect(sent.body.counts).toEqual({ added: 2, changed: 0, same: 0 });
  await answer(sent.body.id, "approved");
  expect(await place("sheet-1")).toMatchObject({
    name: 'Unit 4, "Bhoi" Nagar',
    aliases: ["Bhoinagar", "Unit IV"],
    radius: 3,
  });
  // An empty line does not move the numbers of the lines after it.
  await wrong(() => propose("locality", text.replace("sheet-2,locality", "sheet-2,village")), {
    line: 4,
    column: "kind",
  });
});

test.each([
  ["latitude", { at: [5.9, 85.8] }],
  ["latitude", { at: ["north", 85.8] }],
  ["longitude", { at: [20.3, 98.1] }],
  ["radius_km", { radius: "0" }],
  ["radius_km", { radius: "-3" }],
  ["pin_codes.1", { pins: "751001|051001" }],
  ["state", { state: "Odisha" }],
  ["code", { code: "with space" }],
  ["name_en", { name: "" }],
  ["name_en", { name: "x".repeat(121) }],
] as [string, Partial<Row>][])("a wrong %s in %j is named", async (column, change) => {
  await wrong(() => send({ code: "odd", name: "Oddpur", ...change }), { line: 2, column });
});
