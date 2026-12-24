import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, expect, test } from "vitest";
import { cleanGlb, cleanMovie } from "../src/media-formats.ts";
import { tourAddress } from "../src/modules/media.ts";
import { numbersIn, stopReading } from "../src/read-text.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker, picture } from "./make.ts";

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
  const made = await seller.post("/offers", { intent: "sale", sellerRole: "owner", property: await make.home() });
  return made.body.id as string;
};
const itemOf = async (offerId: string, id: string) =>
  (await seller.get(`/offers/${offerId}`)).body.media.find((item: { id: string }) => item.id === id);

test("an upload goes on from where the connection dropped", async () => {
  const offerId = await draft();
  const file = await picture();
  const { id } = (await seller.post(`/offers/${offerId}/media`, { kind: "photo", bytes: file.length })).body;
  const path = `/uploads/media/${id}`;
  const half = Math.floor(file.length / 2);
  await seller.patch(path, file.subarray(0, half), { "upload-offset": "0" });
  expect((await seller.post(`${path}/complete`)).body.code).toBe("WRONG_STEP");
  expect((await seller.get(path)).body.offset).toBe(half);
  const again = await seller.patch(path, file, { "upload-offset": "0" });
  expect(again).toMatchObject({ status: 409, body: { code: "UPLOAD_OFFSET", offset: half } });
  const rest = await seller.patch(path, file.subarray(half), { "upload-offset": String(half) });
  expect(rest.body.offset).toBe(file.length);
  expect((await seller.post(`${path}/complete`)).status).toBe(202);
  const other = await t.signIn("Not the seller");
  expect((await other.get(path)).status).toBe(404);
});

test("more bytes than promised are refused", async () => {
  const offerId = await draft();
  const { id } = (await seller.post(`/offers/${offerId}/media`, { kind: "photo", bytes: 100 })).body;
  const reply = await seller.patch(`/uploads/media/${id}`, Buffer.alloc(200), { "upload-offset": "0" });
  expect(reply.body.code).toBe("FILE_REFUSED");
  const huge = await seller.post(`/offers/${offerId}/media`, { kind: "photo", bytes: 26 * 2 ** 20 });
  expect(huge.body.code).toBe("FILE_REFUSED");
});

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
  const theirs = (await first.post("/offers", { intent: "sale", sellerRole: "owner", property: await make.home() }))
    .body.id;
  await make.photo(first, theirs, original);

  const copy = await sharp(original).resize(900).jpeg({ quality: 60 }).toBuffer();
  const copier = await t.signIn("Copier");
  const property = await make.home();
  const made = (await copier.post("/offers", { intent: "sale", sellerRole: "owner", property, terms: make.SALE })).body
    .id;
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
    Buffer.from("%PDF-1.4 <</OpenAction <</S/JavaScript/JS(app.alert(1))>>>>"),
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
  expect(await numbersIn(await sign("Call 98765 43210"))).toBe(true);
  expect(await numbersIn(await sign("Living room"))).toBe(false);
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
  expect((await clean(cleanMovie, movie(track("vide"), track("meta")))).problem).toBe("extra_data_track");
  expect((await clean(cleanMovie, movie(track("soun")))).problem).toBe("not_a_video");
  expect((await clean(cleanMovie, Buffer.from("not a movie at all"))).problem).toBe("not_a_video");
  expect((await clean(cleanMovie, original.subarray(0, 40))).problem).toBe("not_a_video");
});

test("a 3D model must carry everything inside it", async () => {
  const glb = (model: object) => {
    const json = Buffer.from(JSON.stringify(model).padEnd(Math.ceil(JSON.stringify(model).length / 4) * 4));
    const head = Buffer.alloc(20);
    head.write("glTF", 0, "latin1");
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(20 + json.length, 8);
    head.writeUInt32LE(json.length, 12);
    head.write("JSON", 16, "latin1");
    return Buffer.concat([head, json]);
  };
  expect((await clean(cleanGlb, glb({ meshes: [{}] }))).problem).toBeNull();
  expect((await clean(cleanGlb, glb({ meshes: [{}], images: [{ uri: "https://spy.example/x.png" }] }))).problem).toBe(
    "outside_files",
  );
  expect((await clean(cleanGlb, Buffer.from("glTF"))).problem).toBe("not_a_model");
});

test("only known tour sites can be embedded", () => {
  expect(tourAddress("https://my.matterport.com/show/?m=abcDEF12345&x=1")).toBe(
    "https://my.matterport.com/show/?m=abcDEF12345",
  );
  expect(tourAddress("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  expect(tourAddress("https://kuula.co/share/collection/7PXyz")).toBe("https://kuula.co/share/collection/7PXyz");
  for (const bad of [
    "https://evil.example/show/?m=abcDEF12345",
    "https://my.matterport.com.evil.example/show/?m=abcDEF12345",
    "javascript:alert(1)",
    "http://youtu.be/dQw4w9WgXcQ",
    'https://youtu.be/x"onload=',
    "",
  ]) {
    expect(tourAddress(bad), bad).toBeNull();
  }
});
