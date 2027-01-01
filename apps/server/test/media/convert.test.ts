import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import exifr from "exifr";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { converter, convertVideo, decodeHeic, Unconvertible } from "../../src/convert.ts";
import { pathOf } from "../../src/files.ts";
import { sourceOf } from "../../src/media-formats.ts";
import { processMedia } from "../../src/processing.ts";
import { screener } from "../../src/screening.ts";
import { switches } from "../../src/settings.ts";
import { type Client, startTest, type Test } from "../help.ts";
import { maker, picture } from "../make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let seller: Client;
let folder: string;
const usual = { program: converter.program, video: { ...converter.video }, picture: screener.picture };

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  seller = await t.signIn("Video seller");
  folder = await mkdtemp(join(tmpdir(), "convert-test-"));
});
afterEach(() => {
  converter.program = usual.program;
  Object.assign(converter.video, usual.video);
  screener.picture = usual.picture;
  switches.convertMedia = true;
  switches.pictureCheck = false;
});
afterAll(async () => {
  await make.stop();
  await t.stop();
  await rm(folder, { recursive: true, force: true });
});

const ffmpeg = async (args: string[]) => {
  const [program] = converter.program()!;
  await promisify(execFile)(program!, ["-hide_banner", "-nostdin", "-y", ...args]);
};
const fresh = (name: string) => join(folder, `${crypto.randomUUID()}-${name}`);
const keep = async (name: string, data: Buffer) => {
  const path = fresh(name);
  await writeFile(path, data);
  return path;
};

const PLACE = "+21.2514+081.6296/";
const CODECS = {
  h264: ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"],
  hevc: ["-c:v", "libx265", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-x265-params", "log-level=error"],
  mpeg4: ["-c:v", "mpeg4"],
  vp8: ["-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8"],
  vp9: ["-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "8"],
};
interface Phone {
  file: string;
  codec: keyof typeof CODECS;
  size: string;
  audio?: "aac" | "libopus" | "libvorbis";
  turned?: number;
  fps?: number;
}

/** One second of a moving test picture, with a position written in as phones do. */
async function record({ file, codec, size, audio, turned, fps = 30 }: Phone): Promise<string> {
  const path = fresh(file);
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    `testsrc=size=${size}:rate=${fps}:duration=1`,
    ...(audio ? ["-f", "lavfi", "-i", "sine=duration=1", "-c:a", audio] : []),
    ...CODECS[codec],
    "-metadata",
    `location=${PLACE}`,
    "-metadata",
    "title=Asha phone",
    path,
  ]);
  if (turned) await turn(path, turned);
  return path;
}

/** Writes into the track header how the phone was held. The pictures stay as they were taken. */
async function turn(path: string, degrees: number) {
  const data = await readFile(path);
  const [cos, sin] = [Math.cos, Math.sin].map((of) => Math.round(of((degrees * Math.PI) / 180)) * 65536);
  // The first track is the pictures.
  const at = data.indexOf("tkhd") + 44;
  for (const [i, value] of [cos!, sin!, 0, -sin!, cos!].entries()) data.writeInt32BE(value, at + i * 4);
  await writeFile(path, data);
}

async function movie(path: string) {
  return convertVideo(path, async (out, made) => ({
    ...made,
    large: await readFile(join(out, "video.mp4")),
    little: await readFile(join(out, "small.mp4")),
    poster: await sharp(await readFile(join(out, "poster.png"))).metadata(),
  }));
}

const PHONES: [Phone, large: [number, number], small: [number, number]][] = [
  [{ file: "iphone.mov", codec: "hevc", size: "1920x1080", audio: "aac" }, [1280, 720], [854, 480]],
  [{ file: "upright.mov", codec: "hevc", size: "1280x720", audio: "aac", turned: 90 }, [720, 1280], [480, 854]],
  [{ file: "over.mov", codec: "h264", size: "1280x720", audio: "aac", turned: 180 }, [1280, 720], [854, 480]],
  [{ file: "left.mov", codec: "h264", size: "640x480", audio: "aac", turned: 270 }, [480, 640], [480, 640]],
  [{ file: "iphone-h264.mov", codec: "h264", size: "1280x720", audio: "aac" }, [1280, 720], [854, 480]],
  [{ file: "iphone-4k.mov", codec: "hevc", size: "3840x2160" }, [1280, 720], [854, 480]],
  [{ file: "android.mp4", codec: "h264", size: "1920x1080", audio: "aac" }, [1280, 720], [854, 480]],
  [{ file: "tall.mp4", codec: "h264", size: "720x1280", audio: "aac" }, [720, 1280], [480, 854]],
  [{ file: "android-hevc.mp4", codec: "hevc", size: "1280x720", audio: "aac" }, [1280, 720], [854, 480]],
  [{ file: "fast.mp4", codec: "h264", size: "1280x720", fps: 60 }, [1280, 720], [854, 480]],
  [{ file: "old.mp4", codec: "mpeg4", size: "320x240", audio: "aac" }, [320, 240], [320, 240]],
  [{ file: "browser.webm", codec: "vp8", size: "640x480", audio: "libvorbis" }, [640, 480], [640, 480]],
  [{ file: "chrome.webm", codec: "vp9", size: "1280x720", audio: "libopus" }, [1280, 720], [854, 480]],
  [{ file: "odd.mp4", codec: "mpeg4", size: "854x482" }, [854, 482], [850, 480]],
  [{ file: "tiny.mp4", codec: "h264", size: "176x144" }, [176, 144], [176, 144]],
  [{ file: "around.mp4", codec: "h264", size: "2560x1280" }, [1920, 960], [960, 480]],
];

test.each(PHONES)("a video from a phone: %o", { timeout: 120_000 }, async (phone, large, small) => {
  const path = await record(phone);
  const sent = await readFile(path);
  expect(sourceOf(sent.subarray(0, 64))).toMatch(/^video\//);
  // MP4 keeps it in a box of its own, as numbers.
  expect(sent.includes("21.2514") || sent.includes("loci")).toBe(true);
  const made = await movie(path);
  expect([made.width, made.height]).toEqual(large);
  expect([made.small.width, made.small.height]).toEqual(small);
  expect([made.poster.width, made.poster.height]).toEqual(large);
  expect(made.seconds).toBeGreaterThan(0.8);
  for (const copy of [made.large, made.little]) {
    expect(copy.includes("21.2514") || copy.includes("loci")).toBe(false);
    expect(copy.includes("Asha")).toBe(false);
    expect(copy.includes("avc1")).toBe(true);
    // Fast start: what a player needs first stands before the pictures.
    expect(copy.indexOf("moov")).toBeLessThan(copy.indexOf("mdat"));
    if (phone.audio) expect(copy.includes("mp4a")).toBe(true);
  }
});

const box = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
};
const full = (type: string, version: number, ...parts: Buffer[]) =>
  box(type, Buffer.from([version, 0, 0, 0]), ...parts);
const u16 = (...values: number[]) => Buffer.from(values.flatMap((value) => [value >> 8, value & 255]));
const u32 = (...values: number[]) => u16(...values.flatMap((value) => [value >>> 16, value & 65535]));
const text = (value: string) => Buffer.from(value, "latin1");

/** The position block of a camera, as it lies in a HEIC file. */
async function position(): Promise<Buffer> {
  const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#000" } })
    .jpeg()
    .withExif({
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "21/1 15/1 0/1",
        GPSLongitudeRef: "E",
        GPSLongitude: "81/1 37/1 0/1",
      },
    })
    .toBuffer();
  const at = jpeg.indexOf("Exif\0\0");
  return Buffer.concat([u32(0), jpeg.subarray(at + 6, at - 2 + jpeg.readUInt16BE(at - 2))]);
}

/** An iPhone photo: one HEVC picture, made by the converter, in the boxes HEIF asks for. */
async function heic({ width = 640, height = 480, turns = 0, place = false, brand = "heic", claims = [0, 0] } = {}) {
  const path = fresh("still.mp4");
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    `testsrc=size=${width}x${height}:rate=1:duration=1`,
    "-frames:v",
    "1",
    ...CODECS.hevc,
    "-tag:v",
    "hvc1",
    path,
  ]);
  const mp4 = await readFile(path);
  const inside = (type: string) => {
    const at = mp4.indexOf(type) - 4;
    return mp4.subarray(at, at + mp4.readUInt32BE(at));
  };
  const items: { type: string; data: Buffer }[] = [{ type: "hvc1", data: inside("mdat").subarray(8) }];
  if (place) items.push({ type: "Exif", data: await position() });

  const meta = (offsets: number[]) =>
    full(
      "meta",
      0,
      full("hdlr", 0, u32(0), text("pict"), Buffer.alloc(13)),
      full("pitm", 0, u16(1)),
      full(
        "iloc",
        0,
        Buffer.from([0x44, 0]),
        u16(items.length),
        ...items.map((item, i) => Buffer.concat([u16(i + 1, 0, 1), u32(offsets[i]!, item.data.length)])),
      ),
      full(
        "iinf",
        0,
        u16(items.length),
        ...items.map((item, i) => full("infe", 2, u16(i + 1, 0), text(`${item.type}\0`))),
      ),
      ...(place ? [full("iref", 0, box("cdsc", u16(2, 1, 1)))] : []),
      box(
        "iprp",
        box(
          "ipco",
          inside("hvcC"),
          full("ispe", 0, u32(claims[0] || width, claims[1] || height)),
          box("irot", Buffer.from([turns])),
        ),
        full("ipma", 0, u32(1), u16(1), Buffer.from([3, 0x81, 0x02, 0x83])),
      ),
    );
  const ftyp = box("ftyp", text(brand), u32(0), text("mif1heic"));
  let at = ftyp.length + meta(items.map(() => 0)).length + 8;
  const offsets = items.map((item) => {
    at += item.data.length;
    return at - item.data.length;
  });
  return Buffer.concat([ftyp, meta(offsets), box("mdat", ...items.map((item) => item.data))]);
}

test.each([
  ["held sideways", {}, [640, 480]],
  ["held upright", { turns: 1 }, [480, 640]],
  ["upside down", { turns: 2 }, [640, 480]],
  ["large", { width: 4032, height: 3024 }, [4032, 3024]],
  ["named as any HEIF picture", { brand: "mif1", place: true }, [640, 480]],
] as const)("an iPhone photo, %s", { timeout: 30_000 }, async (_name, how, size) => {
  const data = await heic(how);
  expect(sourceOf(data.subarray(0, 64))).toBe("image/heic");
  const made = await decodeHeic(await keep("photo.heic", data));
  expect([made.width, made.height]).toEqual(size);
  expect(made.data).toHaveLength(made.width * made.height * 4);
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
async function sent(kind: "photo" | "video", data: Buffer) {
  const made = await seller.post(`/offers/${await draft()}/media`, { kind, bytes: data.length });
  await make.upload(seller, "media", made.body.id, data);
  await processMedia(make.worker, made.body.id);
  const { rows } = await t.owner.query(
    `select state, rejected_reason, source_type, seconds::float8 as seconds, variants, public_key, private_details
     from media where id = $1`,
    [made.body.id],
  );
  return { id: made.body.id as string, ...rows[0] };
}
const shown = (id: string, address: string) => readFile(pathOf(`public/${id}/${address.split("/").at(-1)}`));

test("a HEIC photo becomes the usual pictures, and its position stays with us", { timeout: 30_000 }, async () => {
  const data = await heic({ width: 1280, height: 960, place: true });
  expect((await exifr.gps(data)).latitude).toBeCloseTo(21.25);
  const row = await sent("photo", data);
  expect(row).toMatchObject({ state: "ready", source_type: "image/heic", seconds: null });
  expect(row.private_details.latitude).toBeCloseTo(21.25);
  expect(row.variants.map((copy: { width: number }) => copy.width)).toEqual([480, 960, 1280]);
  const copy = await shown(row.id, row.variants[0].url);
  expect((await sharp(copy).metadata()).exif).toBeUndefined();
  expect((await sent("photo", await picture())).source_type).toBe("image/jpeg");
});

test("a video is kept in two sizes with a still picture, and looked at", { timeout: 60_000 }, async () => {
  let looked = 0;
  switches.pictureCheck = true;
  screener.picture = async () => {
    looked++;
    return 0;
  };
  const path = await record({ file: "walk.mov", codec: "hevc", size: "1280x720", audio: "aac" });
  const row = await sent("video", await readFile(path));
  expect(row).toMatchObject({ state: "ready", source_type: "video/quicktime; codecs=hevc" });
  expect(row.seconds).toBeCloseTo(1, 0);
  expect(looked).toBeGreaterThan(0);
  expect(row.variants.map((copy: { url: string }) => copy.url.split("/").at(-1))).toEqual(["poster.webp", "small.mp4"]);
  expect(row.public_key).toMatch(/video\.mp4$/);
  for (const address of [row.public_key, ...row.variants.map((copy: { url: string }) => copy.url)]) {
    expect((await shown(row.id, address)).includes("21.2514")).toBe(false);
  }

  // Without a picture model it waits for a person, as before.
  screener.picture = null;
  const waiting = await sent("video", await readFile(path));
  expect(waiting).toMatchObject({ state: "checking", rejected_reason: "looked_at" });
  expect(await readFile(pathOf(`hidden/${waiting.id}/small.mp4`))).toBeTruthy();
});

test("a broken file is refused with a reason", { timeout: 60_000 }, async () => {
  const good = await readFile(await record({ file: "good.mp4", codec: "h264", size: "640x480" }));
  const ftyp = good.subarray(0, good.readUInt32BE(0));
  const noise = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) % 251));
  for (const [data, reason] of [
    [good.subarray(0, good.length / 2), "damaged"],
    [Buffer.concat([ftyp, noise]), "damaged"],
    [Buffer.from("not a movie at all"), "not_a_video"],
    // A list of other files is not read as one.
    [Buffer.from("#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n"), "not_a_video"],
  ] as const) {
    expect(await sent("video", data)).toMatchObject({ state: "rejected", rejected_reason: reason });
  }
  const still = await heic();
  for (const data of [still.subarray(0, still.length - 100), Buffer.concat([still.subarray(0, 24), noise])]) {
    expect(await sent("photo", data)).toMatchObject({ state: "rejected", rejected_reason: "damaged" });
  }
});

test("a file that claims a huge picture is refused before the picture is made", { timeout: 30_000 }, async () => {
  const data = await heic({ claims: [30_000, 30_000] });
  expect(await sent("photo", data)).toMatchObject({ state: "rejected" });

  const path = fresh("raw.mov");
  await ffmpeg(["-f", "lavfi", "-i", "testsrc=size=64x48:duration=0.1", "-c:v", "rawvideo", path]);
  const mov = await readFile(path);
  // The size in the description of the pictures.
  const at = mov.indexOf(Buffer.from([0, 64, 0, 48, 0, 72, 0, 0]));
  expect(at).toBeGreaterThan(0);
  mov.writeUInt16BE(60_000, at);
  mov.writeUInt16BE(60_000, at + 2);
  expect(await sent("video", mov)).toMatchObject({ state: "rejected", rejected_reason: "damaged" });
});

/** A program that behaves as asked instead of a converter. */
async function standIn(code: string) {
  const path = await keep("stand-in.mjs", Buffer.from(code));
  converter.program = () => [process.execPath, path];
}
const good = () => record({ file: "any.mp4", codec: "mpeg4", size: "64x48" });
const refusal = async (path: string) => {
  const error = await movie(path).catch((found) => found);
  expect(error).toBeInstanceOf(Unconvertible);
  return (error as Error).message;
};

test("a converter that hangs, grows or crashes ends as a refused file", { timeout: 40_000 }, async () => {
  const path = await good();
  await standIn("setInterval(() => {}, 1000);");
  converter.video.seconds = 3;
  const started = Date.now();
  expect(await refusal(path)).toBe("unreadable");
  expect(Date.now() - started).toBeLessThan(15_000);

  converter.video.seconds = 60;
  converter.video.bytes = 200 * 2 ** 20;
  await standIn("const held = []; setInterval(() => held.push(Buffer.alloc(50 * 2 ** 20, 1)), 20);");
  expect(await refusal(path)).toBe("damaged");

  await standIn("process.abort();");
  expect(await refusal(path)).toBe("damaged");
});

test("the converter gets no settings, no other file and no network", { timeout: 30_000 }, async () => {
  const path = await good();
  const other = JSON.stringify(fileURLToPath(import.meta.url));
  // It says "too long" only when everything it tries is closed to it.
  await standIn(`
    import { readFileSync } from "node:fs";
    let open = ["DATA_KEY", "HASH_KEY", "DATABASE_URL", "NODE_ENV", "SITE_URL"].filter((name) => process.env[name]).length;
    try { readFileSync(${other}); open++; } catch {}
    try { await fetch("http://127.0.0.1:45999/"); open++; } catch (error) { if (error.cause?.code !== "ERR_ACCESS_DENIED") open++; }
    console.error("Input #0\\n  Duration: " + (open ? "00" : "99") + ":00:00.00,\\n  Stream #0:0: Video: h264, yuv420p, 64x48");
    process.exit(1);
  `);
  expect(await refusal(path)).toBe("too_long_video");
});

test("a converter that cannot start is our fault, not the file's", async () => {
  const path = await good();
  converter.program = () => [join(folder, "not-there")];
  const error = await movie(path).catch((found) => found);
  expect(error).not.toBeInstanceOf(Unconvertible);
  expect((error as Error).message).toContain("did not start");
});

test("switched off, the old rules hold", { timeout: 30_000 }, async () => {
  const webm = await readFile(await record({ file: "old.webm", codec: "vp8", size: "64x48" }));
  const still = await heic();
  const mp4 = await readFile(await good());
  switches.convertMedia = false;
  switches.pictureCheck = true;
  expect(await sent("video", webm)).toMatchObject({ state: "rejected", rejected_reason: "not_a_video" });
  expect(await sent("photo", still)).toMatchObject({ state: "rejected", rejected_reason: "not_a_picture" });
  expect(await sent("video", mp4)).toMatchObject({ state: "checking", source_type: null, variants: [] });
});
