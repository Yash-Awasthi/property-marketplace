import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { connect } from "../../src/db.ts";
import { env } from "../../src/env.ts";
import { hasAadhaarNumber, isAadhaarCard, isMasked, verhoeff } from "../../src/identity-number.ts";
import { cleanGlb, cleanMovie } from "../../src/media-formats.ts";
import { joined, processDocument } from "../../src/processing.ts";
import { coverCodes } from "../../src/qr-code.ts";
import { readText, showsContact, stopReading } from "../../src/read-text.ts";
import { switches } from "../../src/settings.ts";
import { checkStoredCards } from "../../src/stored-cards.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let folder: string;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Media seller");
  folder = await mkdtemp(join(tmpdir(), "marketplace-media-"));
});
afterAll(async () => {
  await stopReading();
  await make.stop();
  await t.stop();
  await rm(folder, { recursive: true, force: true });
});

const draft = async () => {
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  return made.body.id as string;
};
const itemOf = async (offerId: string, id: string) =>
  (await seller.get(`/offers/${offerId}`)).body.media.find((item: { id: string }) => item.id === id);

test("the public copy has no position, and the original one is kept for checks", async () => {
  const offerId = await draft();
  const photo = await sharp(await picture())
    .withExif({
      IFD0: { Make: "SecretPhone" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "21/1 15/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "81/1 37/1 0/1" },
    })
    .jpeg()
    .toBuffer();
  const id = await make.photo(seller, offerId, photo);
  const { variants } = await itemOf(offerId, id);
  expect(variants.map((variant: { width: number }) => variant.width)).toEqual([480, 960, 1200]);
  for (const { url } of variants) {
    const copy = (await t.client().get(url.replace("/v1", ""))).body as Buffer;
    expect((await sharp(copy).metadata()).exif).toBeUndefined();
    expect(copy.includes("SecretPhone")).toBe(false);
  }
  const { rows } = await t.owner.query("select private_details from media where id = $1", [id]);
  expect(rows[0].private_details.latitude).toBeCloseTo(21.25, 4);
});

test("files that are not what they say are refused with a reason", async () => {
  const offerId = await draft();
  const program = await make.photo(seller, offerId, Buffer.from("MZ this is a program renamed to photo.jpg"));
  expect(await itemOf(offerId, program)).toMatchObject({ state: "rejected", rejectedReason: "not_a_picture" });
  const small = await make.photo(seller, offerId, await picture(200, 150));
  expect((await itemOf(offerId, small)).rejectedReason).toBe("too_small");
  const flat = await make.photo(seller, offerId, await picture(1200, 900), { kind: "photo_360" });
  expect((await itemOf(offerId, flat)).rejectedReason).toBe("not_a_panorama");
  const round = await make.photo(seller, offerId, await picture(2400, 1200), { kind: "photo_360" });
  expect((await itemOf(offerId, round)).state).toBe("ready");
});

test("a photo taken from another property goes to review, even resized", async () => {
  const original = await picture();
  const first = await t.signIn("Original");
  const theirs = (
    await first.post("/offers", { publicPlace: "1", intent: "sale", sellerRole: "owner", property: await make.home() })
  ).body.id;
  await make.photo(first, theirs, original);

  const copy = await sharp(original).resize(900).jpeg({ quality: 60 }).toBuffer();
  const copier = await t.signIn("Copier");
  const property = await make.home();
  const made = (
    await copier.post("/offers", { publicPlace: "1", intent: "sale", sellerRole: "owner", property, terms: make.SALE })
  ).body.id;
  await make.verify(copier);
  await make.photo(copier, made, copy);
  await make.photo(copier, made);
  await make.photo(copier, made);
  await copier.post(`/offers/${made}/authority`, { kind: "title", documentId: await make.document(copier) });
  const sent = (await copier.post(`/offers/${made}/submit`)).body;
  expect(sent.checks.find((check: { kind: string }) => check.kind === "media")).toMatchObject({
    result: "pending",
    reason: "copied_photo",
  });
});

test("papers with active content are refused", async () => {
  const bad = await make.document(
    seller,
    "title",
    Buffer.from(
      "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R/OpenAction<</S/JavaScript/JS(app.alert)>>>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF",
    ),
  );
  const { items } = (await seller.get("/me/documents")).body;
  expect(items.find((item: { id: string }) => item.id === bad)).toMatchObject({
    state: "rejected",
    rejectedReason: "active_content",
  });
});

test("a phone number written on a photo is read", { timeout: 60_000 }, async () => {
  const sign = (text: string) =>
    sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400" fill="#fff"/><text x="60" y="230" font-family="Arial" font-size="96" fill="#111">${text}</text></svg>`,
      ),
    )
      .png()
      .toBuffer();
  expect(showsContact(await readText(await sign("Call 98765 43210")))).toBe(true);
  expect(showsContact(await readText(await sign("Living room")))).toBe(false);
});

const box = (type: string, ...parts: (Buffer | string)[]) => {
  const body = Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part, "latin1") : part)));
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
};
const track = (kind: string) =>
  box("trak", box("mdia", box("hdlr", Buffer.alloc(8), kind, Buffer.alloc(12))), box("udta", "owner Asha"));
const movie = (...tracks: Buffer[]) =>
  Buffer.concat([
    box("ftyp", "isom"),
    box("moov", ...tracks, box("udta", "\xa9xyz+21.2514+081.6296/"), box("meta", "com.apple.quicktime.location")),
    box("mdat", "pictures"),
  ]);
const clean = async (work: typeof cleanMovie, data: Buffer) => {
  const [from, to] = [join(folder, crypto.randomUUID()), join(folder, crypto.randomUUID())];
  await writeFile(from, data);
  return { problem: await work(from, to), data: await readFile(to) };
};

test("position and owner are blanked in a video, and nothing else moves", async () => {
  const original = movie(track("vide"), track("soun"));
  const { problem, data } = await clean(cleanMovie, original);
  expect(problem).toBeNull();
  expect(data).toHaveLength(original.length);
  expect(data.includes("21.2514")).toBe(false);
  expect(data.includes("Asha")).toBe(false);
  expect(data.includes("location")).toBe(false);
  expect(data.includes("pictures")).toBe(true);
  expect((await clean(cleanMovie, movie(track("soun")))).problem).toBe("not_a_video");
  expect((await clean(cleanMovie, Buffer.from("not a movie at all"))).problem).toBe("not_a_video");
  expect((await clean(cleanMovie, original.subarray(0, 40))).problem).toBe("not_a_video");
  // Cut off inside the long form of a length.
  const cut = Buffer.from([0, 0, 0, 1, ...Buffer.from("mdat")]);
  expect((await clean(cleanMovie, Buffer.concat([box("ftyp", "isom"), cut]))).problem).toBe("not_a_video");
});

const numbers = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => {
    out.writeUInt32BE(value, i * 4);
  });
  return out;
};

/** A track of another kind with these tables: sizes, runs and places of its samples. */
const other = (stsz: number[], stsc: number[], stco: number[]) =>
  box(
    "trak",
    box(
      "mdia",
      box("hdlr", Buffer.alloc(8), "meta", Buffer.alloc(12)),
      box(
        "minf",
        box("stbl", box("stsz", numbers(...stsz)), box("stsc", numbers(...stsc)), box("stco", numbers(...stco))),
      ),
    ),
  );

test("tables that count more than they hold, or name one place many times, are refused", async () => {
  const ftyp = box("ftyp", "isom");
  const mdat = box("mdat", "pictures and more");
  const at = ftyp.length + 8;
  const refused = async (extra: Buffer) =>
    (await clean(cleanMovie, Buffer.concat([ftyp, mdat, box("moov", track("vide"), extra)]))).problem;
  const many = 4_000_000_000;
  expect(await refused(other([0, 1, many], [0, 1, 1, many, 1], [0, many, at]))).toBe("damaged");
  expect(await refused(other([0, 0, many], [0, 1, 1, 1, 1], [0, 1, at]))).toBe("damaged");
  expect(await refused(other([0, 9, 9], [0, 1, 1, 1, 1], [0, 9, ...Array(9).fill(at)]))).toBe("damaged");
});

test("many pages in one picture are made to fit the format", async () => {
  const page = await sharp({ create: { width: 40, height: 2000, channels: 3, background: "#fff" } })
    .png()
    .toBuffer();
  const one = await sharp(await joined(Array(10).fill(page))).metadata();
  expect(one.format).toBe("webp");
  expect(one.height).toBeLessThanOrEqual(16_383);
  expect(one.height).toBeGreaterThan(16_000);
});

test("an unknown track is blanked together with its data, and the video is kept", async () => {
  const flight = "flight path 21.2514";
  const ftyp = box("ftyp", "isom");
  const mdat = box("mdat", "pictures", flight);
  const extra = other([0, flight.length, 1], [0, 1, 1, 1, 1], [0, 1, ftyp.length + 8 + "pictures".length]);
  const original = Buffer.concat([ftyp, mdat, box("moov", track("vide"), extra)]);
  const { problem, data } = await clean(cleanMovie, original);
  expect(problem).toBeNull();
  expect(data).toHaveLength(original.length);
  expect(data.includes("21.2514")).toBe(false);
  expect(data.includes("meta")).toBe(false);
  expect(data.includes("pictures")).toBe(true);
});

/** A made-up number that only has the right check digit. */
const number = Array.from("0123456789")
  .map((last) => `23412341234${last}`)
  .find(verhoeff)!;
const spaced = number.replace(/(\d{4})(?=\d)/g, "$1 ");
const masked = `XXXX XXXX ${number.slice(8)}`;

/** Three corner squares and some dots, as an old card carries them. */
const code = () => {
  const square = (x: number, y: number, size: number, fill: string) =>
    `<rect x="${800 + x * 6}" y="${150 + y * 6}" width="${size * 6}" height="${size * 6}" fill="${fill}"/>`;
  const dots = Array.from({ length: 45 * 45 }, (_, i) => [i % 45, Math.floor(i / 45)] as const)
    .filter(([x, y]) => (x * 7 + y * 13 + x * y) % 3 === 0)
    .map(([x, y]) => square(x, y, 1, "#000"));
  const corners = [
    [0, 0],
    [38, 0],
    [0, 38],
  ].map(
    ([x, y]) =>
      square(x! - 1, y! - 1, 9, "#fff") +
      square(x!, y!, 7, "#000") +
      square(x! + 1, y! + 1, 5, "#fff") +
      square(x! + 2, y! + 2, 3, "#000"),
  );
  return [...dots, ...corners].join("");
};
const card = (shown: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="1200" height="600" fill="#fff"/><g font-family="Arial" fill="#111"><text x="60" y="100" font-size="48">Government of India - Aadhaar</text><text x="60" y="520" font-size="72">${shown}</text></g>${code()}</svg>`,
    ),
  )
    .png()
    .toBuffer();

test("only twelve digits with the right check count as a number", () => {
  expect(hasAadhaarNumber(`No. ${spaced}`)).toBe(true);
  expect(hasAadhaarNumber(number)).toBe(true);
  expect(hasAadhaarNumber(spaced.replace(/\d/g, (digit) => String.fromCharCode(0x966 + Number(digit))))).toBe(true);
  expect(hasAadhaarNumber(`${number.slice(0, 11)}${(Number(number[11]) + 1) % 10}`)).toBe(false);
  expect(hasAadhaarNumber(`VID ${spaced} 5678`)).toBe(false);
  expect(hasAadhaarNumber(`+${number}`)).toBe(false);
  expect(hasAadhaarNumber(masked)).toBe(false);
  expect(isMasked(masked)).toBe(true);
  expect(isAadhaarCard("खसरा के आधार पर", false)).toBe(false);
  expect(isAadhaarCard("आधार", true)).toBe(true);
});

const stateOf = async (id: string) =>
  (await t.owner.query("select state, rejected_reason, content_type, look_first from document where id = $1", [id]))
    .rows[0];

test("an Aadhaar card passes only masked, with its code covered", { timeout: 180_000 }, async () => {
  const before = env.READ_PICTURES;
  env.READ_PICTURES = "on";
  try {
    const full = await card(spaced);
    for (const picture of [full, await sharp(full).rotate(90).png().toBuffer()]) {
      const id = await make.document(seller, "identity", picture);
      expect(await stateOf(id)).toMatchObject({ state: "rejected", rejected_reason: "identity_number" });
    }

    const good = await make.document(seller, "identity", await card(masked));
    expect(await stateOf(good)).toMatchObject({ state: "ready", content_type: "image/webp", look_first: false });

    const blurred = await make.document(seller, "identity", await sharp(full).blur(9).png().toBuffer());
    expect(await stateOf(blurred)).toMatchObject({ state: "ready", look_first: true });

    switches.maskedAadhaar = false;
    const closed = await make.document(seller, "identity", await card(masked));
    expect(await stateOf(closed)).toMatchObject({ state: "rejected", rejected_reason: "masked_not_open" });
  } finally {
    switches.maskedAadhaar = true;
    env.READ_PICTURES = before;
  }
});

test("cards stored before files were read are looked through once", { timeout: 180_000 }, async () => {
  const person = await t.signIn("Stored cards");
  const full = await make.document(person, "identity", await card(spaced));
  const held = await make.document(person, "identity", await card(`${spaced} `));
  const good = await make.document(person, "identity", await card(masked));
  await person.post("/me/verifications", { kind: "identity", documentId: full });
  await t.owner.query("update document set held_for_case = gen_random_uuid() where id = $1", [held]);
  const db = connect(env.WORKER_DATABASE_URL, 1);
  await expect(checkStoredCards(db, true)).rejects.toThrow("READ_PICTURES");
  const before = env.READ_PICTURES;
  env.READ_PICTURES = "on";
  try {
    expect(await checkStoredCards(db, false)).toMatchObject({ deleted: 1, held: 1, covered: 1 });
    expect(await stateOf(full)).toMatchObject({ state: "ready" });
    expect(await checkStoredCards(db, true)).toMatchObject({ deleted: 1, held: 1, covered: 1 });
    expect(await stateOf(full)).toMatchObject({ state: "rejected", rejected_reason: "identity_number" });
    expect(await stateOf(held)).toMatchObject({ state: "ready" });
    expect(await stateOf(good)).toMatchObject({ state: "ready", content_type: "image/webp" });
    expect(await checkStoredCards(db, true)).toMatchObject({ deleted: 0, held: 0, covered: 0 });
  } finally {
    env.READ_PICTURES = before;
    await db.destroy();
    await t.owner.query("delete from system_run where name = 'stored-cards'");
  }
  const { items } = (await person.get("/me/notifications")).body;
  expect(items.some((item: { template: string }) => item.template === "file_refused")).toBe(true);
  const { rows } = await t.owner.query("select result from verification where document_id = $1", [full]);
  expect(rows).toEqual([{ result: "expired" }]);
});

test("a code on a card is painted over", async () => {
  const covered = await coverCodes(await card(masked));
  const { data } = await sharp(covered!)
    .extract({ left: 830, top: 180, width: 200, height: 200 })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(Math.max(...data)).toBe(0);
});

test("a cut-off picture is refused once, with a reason", async () => {
  const offerId = await draft();
  const whole = await sharp(await picture())
    .jpeg()
    .toBuffer();
  const id = await make.photo(seller, offerId, whole.subarray(0, whole.length / 2));
  expect(await itemOf(offerId, id)).toMatchObject({ state: "rejected", rejectedReason: "damaged" });
});

test("a file that stopped its job five times is not tried again", async () => {
  const data = await picture();
  const id = (await seller.post("/documents", { kind: "title", bytes: data.length })).body.id as string;
  await seller.patch(`/uploads/document/${id}`, data, { "upload-offset": "0" });
  await seller.post(`/uploads/document/${id}/complete`);
  await t.owner.query("update pgboss.job set state = 'retry', retry_count = 5 where data ->> 'documentId' = $1", [id]);
  const worker = connect(env.WORKER_DATABASE_URL, 1);
  await processDocument(worker, id);
  await worker.destroy();
  expect(await stateOf(id)).toMatchObject({ state: "rejected", rejected_reason: "unreadable" });
});

test("marks of an editing program set the label", async () => {
  const offerId = await draft();
  const edited = await sharp(await picture())
    .withExif({ IFD0: { Software: "Adobe Photoshop 26.0" } })
    .jpeg()
    .toBuffer();
  const id = await make.photo(seller, offerId, edited);
  const { rows } = await t.owner.query("select altered, altered_found from media where id = $1", [id]);
  expect(rows[0]).toEqual({ altered: true, altered_found: true });
});

describe("models", () => {
  /** `said`: the length that the head of the file gives, when it is not the true one. */
  const glb = (model: object | string, said: { file?: number; json?: number } = {}) => {
    const words = typeof model === "string" ? model : JSON.stringify(model);
    const json = Buffer.from(words.padEnd(Math.ceil(words.length / 4) * 4));
    const head = Buffer.alloc(20);
    head.write("glTF", 0, "latin1");
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(said.file ?? 20 + json.length, 8);
    head.writeUInt32LE(said.json ?? json.length, 12);
    head.write("JSON", 16, "latin1");
    return Buffer.concat([head, json]);
  };
  const meshes = [{}];
  const problem = async (file: Buffer) => (await clean(cleanGlb, file)).problem;

  test("a 3D model must carry everything inside it", async () => {
    expect(await problem(glb({ meshes }))).toBeNull();
    expect(await problem(glb({ meshes, images: [{ uri: "data:image/png;base64,AA==" }, {}] }))).toBeNull();
    for (const uri of ["https://spy.example/x.png", "//spy.example/x.bin", "x.bin"]) {
      expect(await problem(glb({ meshes, images: [{ uri }] }))).toBe("outside_files");
      expect(await problem(glb({ meshes, buffers: [{}, { uri }] }))).toBe("outside_files");
    }
  });

  test("one that our pages could not unpack is refused before anybody waits for it", async () => {
    for (const name of [
      "KHR_draco_mesh_compression",
      "EXT_meshopt_compression",
      "KHR_meshopt_compression",
      "KHR_texture_basisu",
    ]) {
      expect(await problem(glb({ meshes, extensionsUsed: [name] }))).toBe("model_packed");
      expect(await problem(glb({ meshes, extensionsRequired: [name] }))).toBe("model_packed");
    }
    // Other additions change only how it looks.
    expect(await problem(glb({ meshes, extensionsUsed: ["KHR_materials_unlit"] }))).toBeNull();
  });

  test("a file that is none, or is cut off, is refused", async () => {
    expect(await problem(Buffer.from("glTF"))).toBe("not_a_model");
    expect(await problem(glb({ meshes: [] }))).toBe("not_a_model");
    expect(await problem(glb({}))).toBe("not_a_model");
    const first = glb({ meshes });
    first.writeUInt32LE(1, 4);
    expect(await problem(first)).toBe("not_a_model");
    expect(await problem(glb({ meshes }).subarray(0, -4))).toBe("damaged");
    expect(await problem(glb({ meshes }, { file: 9999 }))).toBe("damaged");
    expect(await problem(glb({ meshes }, { json: 0xffffffff }))).toBe("damaged");
    expect(await problem(glb("{not json}"))).toBe("damaged");
  });
});
