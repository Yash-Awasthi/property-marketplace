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
