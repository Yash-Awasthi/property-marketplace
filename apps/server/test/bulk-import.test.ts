import { readdir } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";
import { afterAll, beforeAll, expect, test } from "vitest";
import { pathOf, replace } from "../src/files.ts";
import { runImports } from "../src/modules/bulk-import.ts";
import { processMedia } from "../src/processing.ts";
import { settings, switches } from "../src/settings.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker, picture } from "./make.ts";

let t: Test;
let m: ReturnType<typeof maker>;

beforeAll(async () => {
  t = await startTest();
  m = maker(t);
  await t.owner.query("update locality set pin_codes = '{492007}' where name_en = 'Shankar Nagar'");
});

afterAll(async () => {
  await m.stop();
  await t.stop();
});

const HEADINGS = [
  "intent",
  "seller_role",
  "type",
  "place",
  "district",
  "address",
  "pin_code",
  "latitude",
  "longitude",
  "area",
  "area_unit",
  "bedrooms",
  "khasra",
  "house",
  "municipal_number",
  "street",
  "building",
  "unit",
  "boundary",
  "price",
  "available_from",
  "description",
  "tribal_land",
  "all_owners_agree",
  "owner_died",
  "loan",
  "court_case",
  "pictures",
];
type Cells = Record<string, string | number>;
const CLEAR: Cells = { all_owners_agree: "yes", owner_died: "no", loan: "no", court_case: "no" };

const csv = (rows: Cells[], headings = HEADINGS) => {
  const cell = (value: string | number = "") => `"${String(value).replaceAll('"', '""')}"`;
  const full = rows.map((row): Cells => ({ ...(row.intent === "sale" && CLEAR), ...row }));
  return [headings.join(","), ...full.map((row) => headings.map((name) => cell(row[name])).join(","))].join("\r\n");
};

/** A home nobody has listed, far enough from the others to match none. */
async function home(more: Cells = {}): Promise<Cells> {
  const at = await m.spot();
  return {
    intent: "sale",
    seller_role: "owner",
    type: "home",
    place: "Shankar Nagar",
    district: "Raipur",
    address: "Lane 4, Shankar Nagar, Raipur",
    pin_code: "492007",
    latitude: at.latitude,
    longitude: at.longitude,
    area: 1400,
    area_unit: "sqft",
    bedrooms: 3,
    house: Math.floor(Math.random() * 1e9),
    street: "Lane 4",
    price: 4500000,
    tribal_land: "no",
    ...more,
  };
}

const send = async (who: Client, file: string) => who.post("/imports", { fileName: "list.csv", file });
const start = (who: Client, id: string) => who.post(`/imports/${id}/start`, { publicPlace: settings.publicPlaceText });
const seen = async (who: Client, id: string) => (await who.get(`/imports/${id}`)).body;
const run = (most?: number) => runImports(m.worker, most);
const count = async (text: string, values: unknown[] = []) =>
  (await t.owner.query(`select count(*)::int as n from ${text}`, values)).rows[0].n as number;
const offersOf = (who: Client) => count("offer where seller_id = $1", [who.id]);

async function imported(who: Client, rows: Cells[]) {
  const sent = await send(who, csv(rows));
  expect(sent.body).toMatchObject({ rowsWrong: 0 });
  expect((await start(who, sent.body.id)).status).toBe(200);
  await run();
  return sent.body.id as string;
}

test("one paper and one press serve a whole file, and a reviewer decides it together", {
  timeout: 60_000,
}, async () => {
  switches.approval = true;
  try {
    const seller = await t.signIn("Owner of a building");
    await m.verify(seller);
    const id = await imported(seller, [await home(), await home(), await home()]);
    const offers = (await seen(seller, id)).rows.map((row: { offerId: string }) => row.offerId) as string[];
    // The third has no photo, so it stays a draft and holds up nobody.
    for (const offerId of offers.slice(0, 2)) for (let i = 0; i < 3; i++) await m.photo(seller, offerId);

    const documentId = await m.document(seller, "title");
    const stranger = await t.signIn("Somebody else");
    expect((await stranger.post(`/imports/${id}/paper`, { kind: "title", documentId })).status).toBe(404);
    expect((await seller.post(`/imports/${id}/paper`, { kind: "title", documentId })).body).toEqual({ given: 3 });
    expect((await seller.post(`/imports/${id}/paper`, { kind: "title", documentId })).body.code).toBe("WRONG_STEP");
    const sent = (await seller.post(`/imports/${id}/submit`, {})).body;
    expect(sent).toMatchObject({ sent: 2, more: false, lacking: [{ id: offers[2], code: "INCOMPLETE" }] });

    const [reviewer] = await m.reviewers();
    const rows = async (name: string) =>
      (await reviewer!.get(`/staff/queues/${name}`)).body.items.filter((row: { offerId: string }) =>
        offers.includes(row.offerId),
      );
    const [paper] = await rows("authority");
    expect(paper.sameWaiting).toBeGreaterThan(0);
    const decision = { result: "passed", reason: "The deed names every unit", all: true };
    const decided = await reviewer!.post(`/staff/authority/${paper.id}/decision`, { ...decision, documentId });
    expect(decided.body.others).toBe(2);
    expect(await rows("authority")).toEqual([]);

    const [listing] = await rows("listings");
    expect(listing).toMatchObject({ importId: id, uploadWaiting: 2 });
    const group = (await reviewer!.get(`/staff/uploads/${id}`)).body;
    expect(group.items.map((unit: { offerId: string }) => unit.offerId)).toEqual(offers.slice(0, 2));
    expect(group.items[0]).toMatchObject({ open: [], photos: 3 });
    const chosen = group.items.map(({ offerId, mark }: { offerId: string; mark: string }) => ({ offerId, mark }));
    const approve = (list: object[]) =>
      reviewer!.post(`/staff/uploads/${id}/approve`, { reason: "Looked at each", offers: list });
    expect((await approve([{ ...chosen[0], mark: "00" }])).body.code).toBe("CHANGED");
    expect(
      (await seller.post(`/staff/uploads/${id}/approve`, { reason: "Mine are fine", offers: chosen })).status,
    ).toBe(403);
    expect((await approve(chosen)).body).toEqual({ approved: 2 });
    expect(await count("offer where id = any($1) and status = 'live'", [offers])).toBe(2);
    expect((await reviewer!.get(`/staff/uploads/${id}`)).status).toBe(404);
  } finally {
    switches.approval = false;
  }
});

/** Stored and deflated entries, with the marks that a harmful archive carries. */
function zip(files: { name: string; data: Buffer; deflate?: boolean; mode?: number; flags?: number; size?: number }[]) {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const body = file.deflate ? deflateRawSync(file.data) : file.data;
    const fields = (header: Buffer, from: number) => {
      header.writeUInt16LE(file.flags ?? 0, from);
      header.writeUInt16LE(file.deflate ? 8 : 0, from + 2);
      header.writeUInt32LE(body.length, from + 12);
      header.writeUInt32LE(file.size ?? file.data.length, from + 16);
      header.writeUInt16LE(name.length, from + 20);
    };
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    fields(local, 6);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE((3 << 8) | 20, 4);
    fields(entry, 8);
    entry.writeUInt32LE(((file.mode ?? 0o100644) << 16) >>> 0, 38);
    entry.writeUInt32LE(at, 42);
    parts.push(local, name, body);
    list.push(entry, name);
    at += 30 + name.length + body.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}

async function sendArchive(who: Client, id: string, data: Buffer) {
  expect((await who.post(`/imports/${id}/archive`, { bytes: data.length })).status).toBe(200);
  const half = Math.floor(data.length / 2);
  expect((await who.patch(`/uploads/import/${id}`, data.subarray(0, half), { "upload-offset": "0" })).status).toBe(200);
  expect((await who.get(`/uploads/import/${id}`)).body).toMatchObject({ offset: half, bytes: data.length });
  await who.patch(`/uploads/import/${id}`, data.subarray(half), { "upload-offset": String(half) });
  return who.post(`/uploads/import/${id}/complete`);
}

test("the template has the headings of the form in both languages", async () => {
  const who = await t.signIn("Template reader");
  for (const [lang, first] of [
    ["en", "Sale or rent"],
    ["hi", "बिक्री या किराया"],
  ]) {
    const reply = await who.get(`/imports/template?lang=${lang}`);
    expect(reply.headers["content-type"]).toContain("text/csv");
    const text = String(reply.body);
    expect(text.startsWith(`\uFEFF${first},`)).toBe(true);
    // Its own headings are read back, and it has no rows yet.
    expect((await send(who, text)).body.reason.en).toBe("The file has no rows");
  }
});

/** Each way a row can be wrong: what to change, and the field and code that the row gets. */
const FAULTS: [Cells, string, string][] = [
  [{ intent: "" }, "intent", "wrong_choice"],
  [{ seller_role: "agent" }, "sellerRole", "wrong_choice"],
  [{ type: "castle" }, "property.type", "wrong_choice"],
  [{ place: "Nowhere" }, "property.localityId", "place"],
  [{ place: "" }, "property.localityId", "needed"],
  [{ district: "Durg" }, "property.district", "district_place"],
  [{ address: "Short" }, "property.typedAddress", "too_short"],
  [{ pin_code: "49" }, "property.pinCode", "pin_code"],
  [{ pin_code: "110001" }, "property.pinCode", "pin_code_place"],
  [{ latitude: "north" }, "property.latitude", "not_a_number"],
  [{ latitude: 28.6, longitude: 77.2 }, "", "PIN_FAR"],
  [{ area: -5 }, "property.area.value", "too_small"],
  [{ area_unit: "yards of cloth" }, "property.area.unit", "wrong_choice"],
  [{ house: "" }, "property.identity.house", "house_needed"],
  [{ type: "plot", house: "" }, "property.identity.khasra", "khasra_needed"],
  [{ type: "flat", house: "" }, "property.identity.building", "building_needed"],
  [{ type: "flat", building: "Sun Towers" }, "property.identity.unit", "unit_needed"],
  [
    { type: "flat", building: "Sun Towers", unit: "12", address: "Flat 12, Shankar Nagar" },
    "property.typedAddress",
    "unit_in_address",
  ],
  [
    { type: "plot", khasra: "9/1", boundary: "81.6 21.2 | 81.7 21.3 | 81.7 21.2 | 81.6 21.3" },
    "property.boundary",
    "boundary_crossed",
  ],
  [{ price: "a lot" }, "terms.pricePaise", "not_a_number"],
  [{ price: 0.5 }, "terms.pricePaise", "too_small"],
  [{ available_from: "soon" }, "terms.availableFrom", "not_a_date"],
  [{ description: "x".repeat(5001) }, "terms.description", "too_long"],
  [{ loan: "perhaps" }, "terms.ownership.loan", "wrong_choice"],
  [{ owner_died: "" }, "terms.ownership.ownerDied", "wrong_choice"],
  [{ intent: "rent", ...CLEAR }, "terms.ownership", "wrong_choice"],
  [{ pictures: "front.jpg" }, "", ""],
];

test("a test run of 500 rows names every problem of every row and changes nothing", async () => {
  const who = await t.signIn("Careless broker");
  const listed = await home();
  await imported(who, [listed]);
  const before = [await count("offer"), await count("property")];

  const rows: Cells[] = [];
  for (const [change] of FAULTS) rows.push(await home(change));
  const twin = await home();
  rows.push(twin, twin, listed);
  while (rows.length < 500) rows.push(await home());
  const sent = await send(who, csv(rows));
  expect(sent.status).toBe(201);
  // The row with pictures is judged once the archive is there.
  expect(sent.body).toMatchObject({ rowsTotal: 500, rowsWrong: FAULTS.length - 1 + 2 });
  expect([await count("offer"), await count("property")]).toEqual(before);

  const stored = await seen(who, sent.body.id);
  const at = (line: number) => stored.rows.find((row: { line: number }) => row.line === line);
  FAULTS.forEach(([, field, code], index) => {
    if (!code) return;
    expect(at(index + 2).problems, `${field} ${code}`).toContainEqual(expect.objectContaining({ field, code }));
  });
  const next = FAULTS.length + 2;
  expect(at(next).state).toBe("waiting");
  for (const line of [next + 1, next + 2]) expect(at(line).problems[0].code).toBe("ALREADY_LISTED");
  // Every problem can be shown in both languages: by the code of the form, or by its own words.
  const price = at(FAULTS.findIndex(([change]) => change.price === 0.5) + 2).problems[0];
  expect(price).toMatchObject({ column: { en: "Price in rupees", hi: "कीमत रुपये में" }, values: { least: 1 } });
  expect(at(next + 1).problems[0].hi).toBeTruthy();
  const forRent = at(FAULTS.findIndex(([change]) => change.intent === "rent") + 2).problems[0];
  expect(forRent.column.en).toBe("All owners agree");
});

test("a file is refused as a whole for unknown headings and for more than 500 rows", async () => {
  const who = await t.signIn("Too much");
  const headings = await send(who, "intent,colour\nsale,red");
  expect(headings.status).toBe(400);
  expect(headings.body.reason.en).toContain("colour");
  const rows = await send(who, csv(Array.from({ length: 501 }, () => ({ intent: "sale" }))));
  expect(rows.body.fields.file).toContain("500");
});

test("semicolons, Hindi headings, a mark at the start and line breaks in quotes are read", async () => {
  const who = await t.signIn("Excel user");
  const row = await home({ description: 'Two rooms; "sunny"\nnear the park' });
  const template = String((await who.get("/imports/template?lang=hi")).body)
    .trim()
    .split(",");
  const english = String((await who.get("/imports/template?lang=en")).body)
    .trim()
    .split(",");
  const hindi: Record<string, string> = {
    intent: "Sale or rent",
    seller_role: "Your role",
    type: "Property type",
    place: "Locality or village",
    address: "Address",
    pin_code: "PIN code",
    latitude: "Latitude",
    longitude: "Longitude",
    area: "Area",
    bedrooms: "Bedrooms",
    house: "House number",
    street: "Street",
    description: "Description",
  };
  const names = Object.keys(hindi);
  const cells = names.map((name) => (name === "intent" ? "बिक्री" : String(row[name])));
  const line = (values: string[]) => values.map((value) => `"${value.replaceAll('"', '""')}"`).join(";");
  const headings = names.map((name) => template[english.indexOf(hindi[name]!)]!);
  const sent = await send(who, `\uFEFF${headings.join(";")}\n${line(cells)}\n`);
  expect(sent.body).toMatchObject({ rowsTotal: 1, rowsWrong: 0 });
  await start(who, sent.body.id);
  await run();
  const { rows } = await t.owner.query("select description, status::text from offer where seller_id = $1", [who.id]);
  expect(rows).toEqual([{ description: 'Two rooms; "sunny"\nnear the park', status: "draft" }]);
});

test("a run that stops goes on where it was, the same file is refused, and a day has a limit", async () => {
  const who = await t.signIn("Big office");
  const rows: Cells[] = [];
  for (let i = 0; i < 55; i++) rows.push(await home());
  const file = csv(rows);
  const { id } = (await send(who, file)).body;
  expect((await who.post(`/imports/${id}/start`, {})).body.fields.publicPlace).toBeTruthy();
  await start(who, id);
  await run(3);
  expect(await offersOf(who)).toBe(3);
  expect(await seen(who, id)).toMatchObject({ state: "running", counts: { made: 3, waiting: 52 } });
  expect((await send(who, file)).body.code).toBe("FILE_KNOWN");

  await run(60);
  expect(await offersOf(who)).toBe(50);
  expect(await seen(who, id)).toMatchObject({ state: "running", stoppedCode: "DAY_FULL", day: { left: 0 } });
  const other = (await send(who, csv([await home()]))).body.id;
  expect((await start(who, other)).body.code).toBe("DAY_FULL");

  // The next day.
  await t.owner.query("update listing_import_row set done_at = done_at - interval '1 day' where import_id = $1", [id]);
  await run(60);
  expect(await offersOf(who)).toBe(55);
  expect(await seen(who, id)).toMatchObject({ state: "done", stoppedCode: null, counts: { made: 55 } });
  const told = "notification where account_id = $1 and template = 'import_done' and channel = 'site'";
  expect(await count(told, [who.id])).toBe(1);
  expect((await send(who, file)).body.code).toBe("FILE_KNOWN");

  expect((await who.post(`/imports/${id}/undo`)).status).toBe(200);
  expect(await offersOf(who)).toBe(0);
  expect((await send(who, file)).status).toBe(201);
}, 120_000);

test("the larger number for a day is for who passed the checks before", async () => {
  const who = await t.signIn("Proven broker");
  const day = async () => (await who.get("/imports")).body.day;
  expect(await day()).toMatchObject({ perDay: 50 });
  const made = await imported(who, [await home()]);
  await t.owner.query(
    `insert into offer (property_id, seller_id, seller_role, intent, status, price_paise, published_at)
     select o.property_id, o.seller_id, 'owner', 'sale', 'closed', 100000, now()
     from offer o, generate_series(1, 50) where o.seller_id = $1`,
    [who.id],
  );
  expect(await day()).toMatchObject({ perDay: 500, left: 499 });
  expect(await seen(who, made)).toMatchObject({ day: { perDay: 500 } });
});

test("pictures come from the archive, go through the checks of a photo and count for the storage", async () => {
  const who = await t.signIn("Seller with pictures");
  const { id } = (
    await send(who, csv([await home({ pictures: "Front.jpg|back.jpg" }), await home({ pictures: "no.jpg" })]))
  ).body;
  expect((await start(who, id)).body.fields.archive).toBeTruthy();
  const [front, back] = [await picture(), await picture()];
  const done = await sendArchive(
    who,
    id,
    zip([
      { name: "homes/front.jpg", data: front },
      { name: "back.jpg", data: back, deflate: true },
    ]),
  );
  expect(done.status).toBe(200);
  const checked = await seen(who, id);
  expect(checked).toMatchObject({ rowsWrong: 1, archiveReady: true });
  expect(checked.rows[1].problems[0]).toMatchObject({ field: "pictures", code: "picture_missing" });

  await start(who, id);
  await run();
  const { rows } = await t.owner.query(
    "select m.id, m.state::text, m.bytes::int as bytes from media m join offer o on o.id = m.offer_id where o.seller_id = $1 order by m.position",
    [who.id],
  );
  expect(rows).toEqual([
    { id: expect.any(String), state: "checking", bytes: front.length },
    { id: expect.any(String), state: "checking", bytes: back.length },
  ]);
  const stored = await t.owner.query("select bytes::int as bytes from account_storage where account_id = $1", [who.id]);
  expect(stored.rows[0].bytes).toBe(front.length + back.length);
  for (const row of rows) await processMedia(m.worker, row.id);
  expect(await count("media where id = any($1) and state = 'ready'", [rows.map((row) => row.id)])).toBe(2);

  await who.post(`/imports/${id}/undo`);
  expect(await offersOf(who)).toBe(0);
  expect(await count("media where id = any($1)", [rows.map((row) => row.id)])).toBe(0);
});

test("a harmful archive is refused and removed", async () => {
  const who = await t.signIn("Harmful sender");
  const data = Buffer.from("not really a picture");
  const { id } = (await send(who, csv([await home({ pictures: "a.jpg" })]))).body;
  const harmful = {
    "outside the folder": zip([{ name: "../../etc/a.jpg", data }]),
    "an absolute path": zip([{ name: "/a.jpg", data }]),
    "a link": zip([{ name: "a.jpg", data, mode: 0o120777 }]),
    "another archive": zip([{ name: "more.zip", data }]),
    "a password": zip([{ name: "a.jpg", data, flags: 1 }]),
    "a huge file": zip([{ name: "a.jpg", data, size: settings.upload.photo.bytes + 1 }]),
    "too much in all": zip(Array.from({ length: 90 }, (_, i) => ({ name: `${i}.jpg`, data, size: 25_000_000 }))),
    "no archive at all": data,
  };
  for (const [what, archive] of Object.entries(harmful)) {
    const reply = await sendArchive(who, id, archive);
    expect(reply.status, what).toBe(400);
    expect(reply.body.reason.hi, what).toBeTruthy();
    expect((await who.get(`/uploads/import/${id}`)).status, what).toBe(404);
  }

  // What a file says of its size is not believed while it is unpacked.
  const bomb = zip([{ name: "a.jpg", data: Buffer.alloc(100_000), deflate: true, size: 100 }]);
  expect((await sendArchive(who, id, bomb)).status).toBe(200);
  await start(who, id);
  await run();
  expect((await seen(who, id)).rows[0]).toMatchObject({ state: "refused", problems: [{ code: "archive" }] });
  expect(await offersOf(who)).toBe(0);
});

test("two pictures whose names differ only in capitals are no single picture", async () => {
  const who = await t.signIn("Same names");
  const { id } = (await send(who, csv([await home({ pictures: "Front.jpg" })]))).body;
  const [one, two] = [await picture(), await picture()];
  await sendArchive(
    who,
    id,
    zip([
      { name: "Front.jpg", data: one },
      { name: "front.JPG", data: two },
    ]),
  );
  expect((await seen(who, id)).rows[0].problems[0]).toMatchObject({ code: "picture_missing" });
});

test("a damaged picture leaves none of the others of its row behind", async () => {
  const who = await t.signIn("Half a row");
  const { id } = (await send(who, csv([await home({ pictures: "a.jpg|b.jpg" })]))).body;
  await sendArchive(
    who,
    id,
    zip([
      { name: "a.jpg", data: await picture() },
      { name: "b.jpg", data: Buffer.alloc(100_000), deflate: true, size: 100 },
    ]),
  );
  await start(who, id);
  const before = new Set(await readdir(pathOf("incoming")));
  await run();
  expect((await seen(who, id)).rows[0].state).toBe("refused");
  expect((await readdir(pathOf("incoming"))).filter((name) => !before.has(name))).toEqual([]);
});

test("a possible match waits for the seller, who says it is the same place or another", async () => {
  const first = await t.signIn("First lister");
  const near = await home();
  await m.live(first, {
    property: {
      type: "home",
      localityId: (await m.place()).id,
      typedAddress: near.address,
      pinCode: "492007",
      latitude: near.latitude,
      longitude: near.longitude,
      locationFrom: "map",
      area: { value: 1400, unit: "sqft" },
      bedrooms: 3,
      identity: { house: "17", street: "Lane 4" },
    },
  });
  const who = await t.signIn("Second lister");
  // A municipal number beside a house number can be the same home or not.
  const rows = [
    { ...near, house: "", street: "", municipal_number: "M-18" },
    { ...near, house: "", street: "", municipal_number: "M-19", intent: "rent" },
  ];
  const id = await imported(who, rows);
  const waiting = await seen(who, id);
  expect(waiting.state).toBe("done");
  expect(waiting.rows.map((row: { state: string }) => row.state)).toEqual(["match", "match"]);
  const [candidate] = waiting.rows[0].problems[0].candidates;
  expect(await offersOf(who)).toBe(0);

  const answer = (line: number, body: object) => who.post(`/imports/${id}/rows/${line}/match`, body);
  expect((await answer(2, { answer: "same", propertyId: crypto.randomUUID() })).status).toBe(404);
  expect((await answer(2, { answer: "same", propertyId: candidate.id })).status).toBe(200);
  expect((await answer(3, { answer: "different" })).status).toBe(200);
  await run();
  const { rows: offers } = await t.owner.query(
    "select property_id = $2 as joined, intent::text from offer where seller_id = $1 order by intent",
    [who.id, candidate.id],
  );
  expect(offers).toEqual([
    { joined: false, intent: "rent" },
    { joined: true, intent: "sale" },
  ]);
  expect((await seen(who, id)).state).toBe("done");
});

test("undo closes what is public, keeps its chats and deletes the drafts", async () => {
  const who = await t.signIn("Seller who undoes");
  const id = await imported(who, [await home(), await home()]);
  const [published, draft] = (await seen(who, id)).rows.map((row: { offerId: string }) => row.offerId);
  await m.verify(who);
  for (let i = 0; i < 3; i++) await m.photo(who, published);
  const paper = await m.paper(who, published);
  // Sent for checks by hand: an imported listing passes the same ones.
  expect((await who.post(`/offers/${published}/submit`)).status).toBe(200);
  expect(await m.statusOf(published)).toBe("checking");
  await m.decidePaper(paper.id);
  expect(await m.statusOf(published)).toBe("live");
  const buyer = await t.signIn("Buyer");
  const chat = await buyer.post(`/offers/${published}/conversations`, {
    message: { id: crypto.randomUUID(), body: "Is it still free?" },
  });
  expect(chat.status).toBe(201);

  const stranger = await t.signIn("Stranger");
  expect((await stranger.post(`/imports/${id}/undo`)).status).toBe(404);
  expect((await who.post(`/imports/${id}/undo`)).status).toBe(200);
  const { rows } = await t.owner.query("select id, status::text, closed_reason from offer where seller_id = $1", [
    who.id,
  ]);
  expect(rows).toEqual([{ id: published, status: "closed", closed_reason: "withdrawn" }]);
  expect(await count("offer where id = $1", [draft])).toBe(0);
  expect(
    await count("message m join conversation c on c.id = m.conversation_id where c.offer_id = $1", [published]),
  ).toBe(1);
  expect((await seen(who, id)).counts).toEqual({ undone: 2 });
  expect((await who.post(`/imports/${id}/undo`)).body.code).toBe("WRONG_STEP");
});

test("undo closes the draft of a seller whose data an order holds", async () => {
  const who = await t.signIn("Held seller");
  const id = await imported(who, [await home()]);
  await t.owner.query(
    `with o as (insert into legal_order (kind, authority, reference, demand, subject_type, subject_id, received_at, due_at, recorded_by)
       values ('court', 'High Court', 'X/50', 'Keep everything', 'account', $1, now(), now() + interval '3 hours', $1) returning id)
     insert into legal_hold (order_id, account_id) select id, $1 from o`,
    [who.id],
  );
  expect((await who.post(`/imports/${id}/undo`)).status).toBe(200);
  const { rows } = await t.owner.query("select status::text from offer where seller_id = $1", [who.id]);
  expect(rows).toEqual([{ status: "closed" }]);
});

test("listings of an office need the right for them, also while the file waits", async () => {
  const boss = await t.signIn("Boss");
  await m.verify(boss);
  expect((await boss.post("/office", { name: "Kaveri Homes", kind: "broker" })).status).toBe(201);
  const join = async (name: string, mayList: boolean) => {
    const member = await t.signIn(name);
    await m.verify(member);
    const invited = await boss.post("/office/invites", { contact: member.phone, mayList });
    expect(invited.status).toBe(201);
    expect((await member.post(`/me/office-invites/${invited.body.id}`, { answer: "yes" })).status).toBeLessThan(300);
    return member;
  };
  const allowed = await join("Allowed", true);
  const plain = await join("Without the right", false);
  const office = async (who: Client) => {
    const { rows } = await t.owner.query("select distinct organisation_id from offer where seller_id = $1", [who.id]);
    return rows.map((row) => row.organisation_id);
  };

  // As with a listing typed in by hand: without the right it is the person's own.
  const own = await imported(plain, [await home({ seller_role: "broker" })]);
  expect(await office(plain)).toEqual([null]);
  const shared = await imported(allowed, [await home({ seller_role: "broker" })]);
  expect((await office(allowed))[0]).toBeTruthy();
  // A file is the matter of who brought it.
  expect((await plain.get(`/imports/${shared}`)).status).toBe(404);
  expect((await boss.post(`/imports/${own}/undo`)).status).toBe(404);

  const later = (await send(allowed, csv([await home({ seller_role: "broker" })]))).body.id;
  const running = (await send(allowed, csv([await home({ seller_role: "broker" })]))).body.id;
  await start(allowed, running);
  await t.owner.query("update organisation_member set may_list = false where account_id = $1", [allowed.id]);
  expect((await start(allowed, later)).body.code).toBe("OFFICE_RIGHT");
  await run();
  expect(await seen(allowed, running)).toMatchObject({ state: "failed", stoppedCode: "OFFICE_RIGHT" });
  // Their own listing stays theirs without the right. One that a colleague took over does not.
  await t.owner.query("update offer set seller_id = $2 where seller_id = $1", [allowed.id, boss.id]);
  expect((await allowed.post(`/imports/${shared}/undo`)).body.code).toBe("OFFICE_RIGHT");
});

test("a place of a common name is found by its district", async () => {
  await t.owner.query(
    `insert into locality (official_code, kind, state_code, district, name_en, latitude, longitude, search_keys)
     select 'test-rampur-' || n, 'locality', state_code, 'District ' || n, 'Rampur', latitude, longitude, 'rmpr'
     from locality, generate_series(1, 25) n where name_en = 'Shankar Nagar' and district = 'Raipur'`,
  );
  const who = await t.signIn("Common name");
  const sent = await send(who, csv([await home({ place: "Rampur", district: "District 25" })]));
  const [row] = (await seen(who, sent.body.id)).rows;
  expect(row.problems.map((problem: { field: string }) => problem.field)).not.toContain("property.localityId");
});

test("a row whose picture left the archive after the check is refused, and the next one goes on", async () => {
  const who = await t.signIn("Archive changed");
  const { id } = (await send(who, csv([await home({ pictures: "front.jpg" }), await home()]))).body;
  await sendArchive(who, id, zip([{ name: "front.jpg", data: await picture() }]));
  await replace(`incoming/${id}`, zip([{ name: "other.jpg", data: await picture() }]));
  await start(who, id);
  await run();
  const { rows } = await seen(who, id);
  expect(rows.map((row: { state: string }) => row.state)).toEqual(["refused", "made"]);
  expect(rows[0].problems[0]).toMatchObject({ field: "pictures", code: "archive" });
});

test("a second word that the archive is complete changes nothing once the file runs", async () => {
  const who = await t.signIn("Sends it twice");
  const { id } = (await send(who, csv([await home({ pictures: "front.jpg" }), await home()]))).body;
  await sendArchive(who, id, zip([{ name: "front.jpg", data: await picture() }]));
  const states = async () => (await seen(who, id)).rows.map((row: { state: string }) => row.state);
  const other = await t.owner.connect();
  try {
    // The start of the file is under way while the second call still reads the archive.
    await other.query("begin");
    await other.query("update listing_import set state = 'running', started_at = now() where id = $1", [id]);
    await other.query("update listing_import_row set state = 'refused' where import_id = $1 and line = 3", [id]);
    const second = who.post(`/uploads/import/${id}/complete`);
    await expect.poll(() => count("pg_locks where not granted")).toBeGreaterThan(0);
    await other.query("commit");
    expect((await second).body.code).toBe("WRONG_STEP");
  } finally {
    other.release();
  }
  expect(await states()).toEqual(["waiting", "refused"]);
  await t.owner.query("update listing_import set state = 'failed' where id = $1", [id]);
});

test("in a file with semicolons a comma is a decimal mark, groups are read, and what can be both is refused", async () => {
  const who = await t.signIn("Decimal commas");
  const rows = [
    await home({ area: "1200,5", price: "4500,50" }),
    await home({ area: "1400.25", price: "45,00,000" }),
    await home({ area: "1,200", price: "4500000" }),
    await home({ area: "1.200,50", price: "4500000" }),
  ];
  const file = [
    HEADINGS.join(";"),
    ...rows.map((row) => HEADINGS.map((name) => `"${row[name] ?? ""}"`).join(";")),
  ].join("\n");
  const sent = await send(who, file);
  expect(sent.body).toMatchObject({ rowsTotal: 4, rowsWrong: 2 });
  const stored = (await seen(who, sent.body.id)).rows;
  for (const row of stored.slice(2)) {
    expect(row.problems).toEqual([expect.objectContaining({ field: "property.area.value", code: "not_a_number" })]);
  }
  const facts = await t.owner.query(
    `select (facts #>> '{property,area,value}')::float as area, (facts #>> '{terms,pricePaise}')::float as price
     from listing_import_row where import_id = $1 and state = 'waiting' order by line`,
    [sent.body.id],
  );
  expect(facts.rows).toEqual([
    { area: 1200.5, price: 4500_50 },
    { area: 1400.25, price: 45_00_000_00 },
  ]);
});

test("a flat names its project by the RERA number, however that is written", async () => {
  const builder = await t.signIn("Builder with a number");
  const at = await m.spot();
  const { propertyId } = await m.live(builder, {
    role: "builder",
    property: {
      ...(await m.home(at)),
      type: "project",
      projectName: "Numbered Court",
      bedrooms: undefined,
      identity: { reraNumber: "P-BPL-17-001" },
    },
  });
  const who = await t.signIn("Flats of the project");
  const flat = (project: string, unit: string) =>
    home({ ...at, type: "flat", house: "", street: "", building: "Numbered Court", unit, project });
  const sent = await send(
    who,
    csv(
      [await flat("P-BPL-17-001", "11"), await flat("p bpl 17 001", "12"), await flat("P-BPL-17-002", "13")],
      [...HEADINGS, "project"],
    ),
  );
  expect(sent.body).toMatchObject({ rowsTotal: 3, rowsWrong: 1 });
  const facts = await t.owner.query(
    "select facts #>> '{property,projectId}' as project from listing_import_row where import_id = $1 order by line",
    [sent.body.id],
  );
  expect(facts.rows.map((row) => row.project)).toEqual([propertyId, propertyId, null]);
});

test("a row that keeps failing is given up after three tries, and the rest goes on", async () => {
  const who = await t.signIn("One bad row");
  await t.owner.query(`create function break_row() returns trigger language plpgsql as $$
    begin raise exception 'a fault of our own'; end $$;
    create trigger break_row before insert on offer for each row when (new.price_paise = 123456700) execute function break_row()`);
  const sent = await send(who, csv([await home({ price: 1234567 }), await home()]));
  expect((await start(who, sent.body.id)).status).toBe(200);
  for (let tries = 0; tries < 2; tries++) await expect(run()).rejects.toThrow("could not be brought in");
  await run();
  const { rows } = await t.owner.query(
    "select state::text, problems -> 0 ->> 'code' as code from listing_import_row where import_id = $1 order by line",
    [sent.body.id],
  );
  expect(rows).toEqual([
    { state: "refused", code: "failed" },
    { state: "made", code: null },
  ]);
  await t.owner.query("drop trigger break_row on offer");
});
