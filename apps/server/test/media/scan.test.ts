import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, test } from "vitest";
import { cleanScan } from "../../src/scan-file.ts";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "marketplace-scan-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

async function clean(data: Buffer) {
  const [from, to] = [join(folder, "in"), join(folder, "out")];
  await rm(to, { force: true });
  await writeFile(from, data);
  const problem = await cleanScan(from, to);
  return { problem, out: problem ? null : await readFile(to) };
}

const NAMES = [
  "x",
  "y",
  "z",
  "nx",
  "f_dc_0",
  "f_dc_1",
  "f_dc_2",
  "opacity",
  "scale_0",
  "scale_1",
  "scale_2",
  "rot_0",
  "rot_1",
  "rot_2",
  "rot_3",
];
/** Spot `i` stands at (i, 1, 2), and later ones are larger. */
function ply(count: number, claimed = count, names = NAMES) {
  const head = `ply\nformat binary_little_endian 1.0\ncomment made at 21.25,81.63 by Asha\nelement vertex ${claimed}\n${names
    .map((name) => `property float ${name}`)
    .join("\n")}\nend_header\n`;
  const body = Buffer.alloc(count * names.length * 4);
  for (let i = 0; i < count; i++) {
    const spot: Record<string, number> = {
      x: i,
      y: 1,
      z: 2,
      opacity: 4,
      rot_0: 1,
      scale_0: -5 + i / count,
      scale_1: -5,
      scale_2: -5,
    };
    names.forEach((name, n) => {
      body.writeFloatLE(spot[name] ?? 0, (i * names.length + n) * 4);
    });
  }
  return Buffer.concat([Buffer.from(head), body]);
}

test("a PLY scan becomes our form: largest first, up is up, nothing else kept", async () => {
  const { problem, out } = await clean(ply(300));
  expect(problem).toBeNull();
  expect(out!.length).toBe(300 * 32);
  expect([out!.readFloatLE(0), out!.readFloatLE(4), out!.readFloatLE(8)]).toEqual([299, -1, -2]);
  expect(out!.readFloatLE(299 * 32)).toBe(0);
  // Grey, nearly solid, and half a turn about x.
  expect([...out!.subarray(24, 32)]).toEqual([128, 128, 128, 250, 128, 255, 128, 128]);
  expect(out!.includes("Asha")).toBe(false);
});

test("an SPZ scan is read too", async () => {
  const count = 200;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(0x5053474e, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(count, 8);
  head[13] = 12;
  const places = Buffer.alloc(count * 9);
  for (let i = 0; i < count; i++) places.writeIntLE(-2 * 4096, i * 9, 3);
  const rest = [
    Buffer.alloc(count, 255),
    Buffer.alloc(count * 3, 128),
    Buffer.alloc(count * 3, 100),
    Buffer.alloc(count * 3, 128),
  ];
  const { problem, out } = await clean(gzipSync(Buffer.concat([head, places, ...rest])));
  expect(problem).toBeNull();
  expect(out!.readFloatLE(0)).toBe(-2);
  expect(out!.readFloatLE(12)).toBeCloseTo(Math.exp(100 / 16 - 10), 5);
  // Our own form can be sent again.
  expect((await clean(out!)).problem).toBeNull();
});

test("broken and other files are refused with a reason", async () => {
  const cases: [string, Buffer, string][] = [
    ["cut short", ply(300).subarray(0, 9000), "damaged"],
    ["claims too many", ply(300, 9_000_000), "damaged"],
    ["a cloud of points without shape", ply(300, 300, ["x", "y", "z"]), "not_a_scan"],
    ["empty", ply(0), "not_a_scan"],
    ["a model", Buffer.concat([Buffer.from("glTF"), randomBytes(400)]), "scan_is_a_model"],
    ["text", Buffer.from("hello world, this is not a scan at all"), "not_a_scan"],
    ["broken archive", Buffer.concat([Buffer.from([0x1f, 0x8b]), randomBytes(500)]), "damaged"],
    ["archive of something else", gzipSync(Buffer.alloc(5000)), "not_a_scan"],
  ];
  for (const [name, data, reason] of cases) expect([name, (await clean(data)).problem]).toEqual([name, reason]);
});

test("spots with impossible numbers are left out", async () => {
  const data = ply(300);
  const start = data.indexOf("end_header\n") + 11;
  for (let i = 0; i < 50; i++) data.writeFloatLE(i % 2 ? Number.NaN : 1e30, start + i * NAMES.length * 4);
  expect((await clean(data)).out!.length).toBe(250 * 32);
});

interface Spot {
  at?: number[];
  size?: number[];
  colour?: number[];
  turn?: number[];
}
/** Our own form: numbers for place and size, bytes for colour and turn. */
function splat(spots: Spot[]) {
  const data = Buffer.alloc(spots.length * 32);
  spots.forEach(({ at = [0, 0, 0], size = [1, 1, 1], colour = [10, 20, 30, 200], turn = [192, 128, 128, 128] }, i) => {
    [...at, ...size].forEach((value, n) => void data.writeFloatLE(value, i * 32 + n * 4));
    [...colour, ...turn].forEach((value, n) => {
      data[i * 32 + 24 + n] = value;
    });
  });
  return data;
}
const some = (count: number, spot: Spot = {}) => Array.from({ length: count }, () => spot);
const floats = (out: Buffer, spot = 0) => Array.from({ length: 6 }, (_, n) => out.readFloatLE(spot * 32 + n * 4));
const bytesOf = (out: Buffer, spot = 0) => [...out.subarray(spot * 32 + 24, spot * 32 + 32)];

test("every number of our own form is kept, turned upright", async () => {
  const { out } = await clean(splat(some(100, { at: [1, 2, 3], size: [0.5, 0.25, 2], turn: [160, 192, 224, 255] })));
  expect(floats(out!)).toEqual([1, -2, -3, 0.5, 0.25, 2]);
  // (32, 64, 96, 127) of 128 is 174.5 long, and half a turn about x makes w, x, y, z into -x, w, -z, y.
  const turned = [-64, 32, -127, 96].map((part) => Math.round((part / Math.hypot(32, 64, 96, 127)) * 128 + 128));
  expect(bytesOf(out!)).toEqual([10, 20, 30, 200, ...turned]);
});

test("every number of a PLY is kept, whatever stands between them", async () => {
  const one = {
    x: 1,
    y: 2,
    z: 3,
    scale_0: Math.log(0.5),
    scale_1: Math.log(0.25),
    scale_2: Math.log(2),
    f_dc_0: 1,
    f_dc_1: 0,
    f_dc_2: -1,
    opacity: 0,
    rot_0: 1,
    rot_1: 2,
    rot_2: 3,
    rot_3: 4,
  };
  const head = [
    "ply",
    "format binary_little_endian 1.0",
    "element vertex 100",
    "property double when",
    ...Object.keys(one).flatMap((name) => ["property uchar mark", `property float32 ${name}`]),
    "property ushort last",
    // What comes after the spots is not read and not counted.
    "element face 1",
    "property float x",
    "property list uchar int vertex_indices",
    "end_header\n",
  ].join("\n");
  const spot = Buffer.alloc(8 + 14 * 5 + 2, 0xff);
  Object.values(one).forEach((value, n) => void spot.writeFloatLE(value, 8 + n * 5 + 1));
  const { problem, out } = await clean(Buffer.concat([Buffer.from(head), ...some(100).map(() => spot)]));
  expect(problem).toBeNull();
  const [x, y, z, ...size] = floats(out!);
  expect([x, y, z]).toEqual([1, -2, -3]);
  for (const [n, wanted] of [0.5, 0.25, 2].entries()) expect(size[n]).toBeCloseTo(wanted, 6);
  const turned = [-2, 1, -4, 3].map((part) => Math.round((part / Math.sqrt(30)) * 128 + 128));
  expect(bytesOf(out!)).toEqual([199, 128, 56, 128, ...turned]);
});

/** A packed scan of equal spots. */
function spz(given: { count?: number; claimed?: number; magic?: number; version?: number } = {}) {
  const { count = 100, magic = 0x5053474e, version = 2 } = given;
  const claimed = given.claimed ?? count;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(magic, 0);
  head.writeUInt32LE(version, 4);
  head.writeUInt32LE(claimed, 8);
  // Steps of 1/256.
  head[13] = 8;
  const place = Buffer.alloc(9);
  [384, -512, 64].forEach((value, n) => void place.writeIntLE(value, n * 3, 3));
  const each = (bytes: number[]) => Buffer.concat(some(count).map(() => Buffer.from(bytes)));
  return Buffer.concat([
    head,
    ...some(count).map(() => place),
    each([255]),
    each([255, 140, 0]),
    each([160, 144, 128]),
    each([204, 128, 128]),
  ]);
}

test("every number of an SPZ is kept", async () => {
  const { problem, out } = await clean(gzipSync(spz()));
  expect(problem).toBeNull();
  const [x, y, z, ...size] = floats(out!);
  expect([x, y, z]).toEqual([1.5, -2, 0.25]);
  for (const [n, wanted] of [1, Math.exp(-1), Math.exp(-2)].entries()) expect(size[n]).toBeCloseTo(wanted, 6);
  expect(bytesOf(out!)).toEqual([255, 151, 0, 255, 230, 205, 129, 129]);
});

test("the spots that are seen most come first", async () => {
  const spots = [
    ...some(100, { size: [0.01, 0.01, 0.01] }),
    // Long and thin, then the same size all round, once half clear.
    { at: [1, 0, 0], size: [1, 0.01, 0.01], colour: [0, 0, 0, 255] },
    { at: [2, 0, 0], size: [0.5, 0.5, 0.5], colour: [0, 0, 0, 255] },
    { at: [3, 0, 0], size: [0.5, 0.5, 0.5], colour: [0, 0, 0, 120] },
  ];
  const { out } = await clean(splat(spots));
  expect([0, 1, 2, 3].map((n) => floats(out!, n)[0])).toEqual([2, 3, 1, 0]);
});

test("what no eye could see is left out, up to each limit", async () => {
  const kept = [{ at: [99_999, 0, 0] }, { size: [9_999, 0, 0] }, { colour: [0, 0, 0, 2] }];
  const gone = [
    { at: [100_000, 0, 0] },
    { at: [0, -100_000, 0] },
    { at: [0, 0, 100_000] },
    { size: [10_000, 1, 1] },
    { size: [1, 1, 10_000] },
    { colour: [0, 0, 0, 1] },
  ];
  expect((await clean(splat([...some(100), ...kept, ...gone]))).out!.length).toBe(103 * 32);
  // A hundred usable spots are the least.
  expect((await clean(splat([...some(100), ...gone]))).problem).toBeNull();
  expect((await clean(splat([...some(99), ...gone]))).problem).toBe("not_a_scan");
});

test("bytes that only have the length of our form are no scan", async () => {
  for (const spot of [{ size: [1, -0.1, 1] }, { at: [0, Number.NaN, 0] }, { turn: [191, 128, 128, 128] }]) {
    expect((await clean(splat([...some(200), spot]))).problem, JSON.stringify(spot)).toBe("not_a_scan");
  }
  expect((await clean(Buffer.concat([splat(some(200)), Buffer.alloc(1)]))).problem).toBe("not_a_scan");
  // Far behind the start such a spot is only left out.
  expect((await clean(splat([...some(1000), { at: [0, Number.NaN, 0] }]))).out!.length).toBe(1000 * 32);
});

test("a packed scan of another kind or with a false count is refused", async () => {
  for (const [name, data, reason] of [
    ["another program", spz({ magic: 0x5053474f }), "not_a_scan"],
    ["another version", spz({ version: 3 }), "not_a_scan"],
    ["only a part of its head", spz().subarray(0, 15), "not_a_scan"],
    ["one more than there are", spz({ claimed: 101 }), "damaged"],
    ["more than anyone may send", spz({ claimed: 8_000_001 }), "damaged"],
  ] as const) {
    expect((await clean(gzipSync(data))).problem, name).toBe(reason);
  }
});

test("a PLY that is no scan is refused with its reason", async () => {
  const good = ply(150).toString("latin1");
  const changed = (from: string, to: string) => Buffer.from(good.replace(from, to), "latin1");
  expect((await clean(changed("", ""))).problem).toBeNull();
  for (const [name, data, reason] of [
    ["written as text", changed("binary_little_endian", "ascii"), "not_a_scan"],
    ["numbers the other way round", changed("binary_little_endian", "binary_big_endian"), "not_a_scan"],
    ["no word on how it is written", changed("format binary_little_endian 1.0\n", ""), "not_a_scan"],
    ["faces before the spots", changed("element vertex", "element face 1\nelement vertex"), "not_a_scan"],
    ["no spots at all", changed("element vertex 150\n", ""), "not_a_scan"],
    ["an unknown kind of number", changed("property float nx", "property quarter nx"), "not_a_scan"],
    ["whole numbers for a place", changed("property float y", "property int y"), "not_a_scan"],
    ["a head without an end", changed("end_header\n", "end_of_it\n"), "damaged"],
    ["half a spot too many", changed("vertex 150", "vertex 150.5"), "damaged"],
    ["one spot too many", changed("vertex 150", "vertex 151"), "damaged"],
  ] as const) {
    expect((await clean(data)).problem, name).toBe(reason);
  }
});
