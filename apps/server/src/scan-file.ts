/**
 * Scans of rooms made of many small soft spots (gaussian splats), as phone apps save them: PLY, SPZ and
 * SPLAT. All become one plain form of 32 bytes for each spot, up is +y, and the spots that are seen most come
 * first, so that a phone may stop reading early. Nothing else of the file is kept.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { gunzipSync } from "node:zlib";

/** What is kept, and what a file may claim to hold. */
const MOST = 1_000_000;
const MOST_IN_FILE = 8_000_000;
const LEAST = 100;
const MOST_UNPACKED = 700 * 2 ** 20;
const SPOT = 32;
/** From the colour part of the files to a colour. */
const COLOUR = 0.28209479177387814;

interface Spots {
  count: number;
  /** Writes spot `i`: place, size, colour with alpha from 0 to 1, turn as w, x, y, z. */
  read(i: number, into: Float64Array): void;
  /** The file has +y down, as the training programs do. */
  down: boolean;
}

class Broken extends Error {}
const sigmoid = (value: number) => 1 / (1 + Math.exp(-value));

const SIZES: Record<string, number> = {
  char: 1,
  uchar: 1,
  int8: 1,
  uint8: 1,
  short: 2,
  ushort: 2,
  int16: 2,
  uint16: 2,
  int: 4,
  uint: 4,
  int32: 4,
  uint32: 4,
  float: 4,
  float32: 4,
  double: 8,
  float64: 8,
};

function ply(data: Buffer): Spots {
  const end = data.subarray(0, 65_536).indexOf("end_header\n");
  if (end < 0) throw new Broken("damaged");
  const lines = data
    .toString("latin1", 0, end)
    .split("\n")
    .map((line) => line.trim().split(/\s+/));
  if (!lines.some(([word, kind]) => word === "format" && kind === "binary_little_endian"))
    throw new Broken("not_a_scan");
  // The spots must come first. What follows them is not read.
  const first = lines.findIndex(([word]) => word === "element");
  const [, name, claimed] = lines[first] ?? [];
  if (name !== "vertex") throw new Broken("not_a_scan");
  const at = new Map<string, number>();
  let stride = 0;
  for (const [word, type, property] of lines.slice(first + 1)) {
    if (word === "element") break;
    if (word !== "property") continue;
    const size = SIZES[type!];
    if (!size) throw new Broken("not_a_scan");
    if (size === 4 && type!.startsWith("float")) at.set(property!, stride);
    stride += size;
  }
  const names = [
    "x",
    "y",
    "z",
    "scale_0",
    "scale_1",
    "scale_2",
    "f_dc_0",
    "f_dc_1",
    "f_dc_2",
    "opacity",
    "rot_0",
    "rot_1",
    "rot_2",
    "rot_3",
  ];
  const places = names.map((wanted) => at.get(wanted) ?? -1);
  if (places.includes(-1)) throw new Broken("not_a_scan");
  const start = end + "end_header\n".length;
  const count = Number(claimed);
  if (!Number.isInteger(count) || count > MOST_IN_FILE || start + count * stride > data.length)
    throw new Broken("damaged");
  return {
    count,
    down: true,
    read(i, into) {
      for (let n = 0; n < 14; n++) into[n] = data.readFloatLE(start + i * stride + places[n]!);
      for (let n = 3; n < 6; n++) into[n] = Math.exp(into[n]!);
      for (let n = 6; n < 9; n++) into[n] = 0.5 + COLOUR * into[n]!;
      into[9] = sigmoid(into[9]!);
    },
  };
}

/** Version 2 of the format, with every part of all spots behind the other. */
function spz(packed: Buffer): Spots {
  let data: Buffer;
  try {
    data = gunzipSync(packed, { maxOutputLength: MOST_UNPACKED });
  } catch {
    throw new Broken("damaged");
  }
  if (data.length < 16 || data.readUInt32LE(0) !== 0x5053474e || data.readUInt32LE(4) !== 2)
    throw new Broken("not_a_scan");
  const count = data.readUInt32LE(8);
  const step = 1 / 2 ** data[13]!;
  if (count > MOST_IN_FILE || 16 + count * 19 > data.length) throw new Broken("damaged");
  const alphas = 16 + count * 9;
  const colours = alphas + count;
  const scales = colours + count * 3;
  const turns = scales + count * 3;
  return {
    count,
    down: false,
    read(i, into) {
      for (let n = 0; n < 3; n++) {
        into[n] = data.readIntLE(16 + i * 9 + n * 3, 3) * step;
        into[3 + n] = Math.exp(data[scales + i * 3 + n]! / 16 - 10);
        into[6 + n] = 0.5 + (COLOUR * (data[colours + i * 3 + n]! / 255 - 0.5)) / 0.15;
        into[11 + n] = data[turns + i * 3 + n]! / 127.5 - 1;
      }
      into[9] = data[alphas + i]! / 255;
      into[10] = Math.sqrt(Math.max(0, 1 - into[11]! ** 2 - into[12]! ** 2 - into[13]! ** 2));
    },
  };
}

/** This form has no mark of its own, so the first spots must make sense. */
function splat(data: Buffer): Spots {
  if (data.length % SPOT) throw new Broken("not_a_scan");
  const count = data.length / SPOT;
  const spots: Spots = {
    count,
    down: true,
    read(i, into) {
      const at = i * SPOT;
      for (let n = 0; n < 6; n++) into[n] = data.readFloatLE(at + n * 4);
      for (let n = 0; n < 4; n++) {
        into[6 + n] = data[at + 24 + n]! / 255;
        into[10 + n] = (data[at + 28 + n]! - 128) / 128;
      }
    },
  };
  const one = new Float64Array(14);
  for (let i = 0; i < Math.min(count, 1000); i++) {
    spots.read(i, one);
    const turn = Math.hypot(one[10]!, one[11]!, one[12]!, one[13]!);
    if (!one.every(Number.isFinite) || Math.min(one[3]!, one[4]!, one[5]!) < 0 || turn < 0.5)
      throw new Broken("not_a_scan");
  }
  return spots;
}

/** Small numbers in a file can claim anything, so each spot is looked at. */
const usable = (one: Float64Array) =>
  one.every(Number.isFinite) &&
  Math.max(Math.abs(one[0]!), Math.abs(one[1]!), Math.abs(one[2]!)) < 1e5 &&
  Math.max(one[3]!, one[4]!, one[5]!) < 1e4 &&
  one[9]! > 0.004;

function packed(spots: Spots): Buffer {
  const one = new Float64Array(14);
  const weight = new Float32Array(spots.count);
  let good = 0;
  for (let i = 0; i < spots.count; i++) {
    spots.read(i, one);
    if (!usable(one)) continue;
    good++;
    weight[i] = one[9]! * Math.cbrt(one[3]! * one[4]! * one[5]!) + 1e-12;
  }
  if (good < LEAST) throw new Broken("not_a_scan");
  const order = new Uint32Array(spots.count);
  for (let i = 0; i < order.length; i++) order[i] = i;
  order.sort((a, b) => weight[b]! - weight[a]!);
  const kept = Math.min(good, MOST);
  const out = Buffer.alloc(kept * SPOT);
  const byte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  for (let n = 0; n < kept; n++) {
    spots.read(order[n]!, one);
    let [w, x, y, z] = [one[10]!, one[11]!, one[12]!, one[13]!];
    const length = Math.hypot(w, x, y, z) || 1;
    [w, x, y, z] = [w / length, x / length, y / length, z / length];
    if (spots.down) {
      // Half a turn about the x axis.
      one[1] = -one[1]!;
      one[2] = -one[2]!;
      [w, x, y, z] = [-x, w, -z, y];
    }
    const at = n * SPOT;
    for (let part = 0; part < 6; part++) out.writeFloatLE(one[part]!, at + part * 4);
    for (let part = 0; part < 4; part++) out[at + 24 + part] = byte(one[6 + part]! * 255);
    [w, x, y, z].forEach((part, i) => {
      out[at + 28 + i] = byte(part * 128 + 128);
    });
  }
  return out;
}

/** Writes the scan in our form. Returns why it is refused, or null. */
export async function cleanScan(from: string, to: string): Promise<string | null> {
  const data = await readFile(from);
  try {
    const head = data.toString("latin1", 0, 4);
    if (head === "glTF") return "scan_is_a_model";
    const spots =
      /^ply\r?\n/.test(head.padEnd(4)) || head.startsWith("ply")
        ? ply(data)
        : data.readUInt16BE(0) === 0x1f8b
          ? spz(data)
          : splat(data);
    const out = packed(spots);
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, out);
    return null;
  } catch (error) {
    if (error instanceof Broken) return error.message;
    if (error instanceof RangeError) return "damaged";
    throw error;
  }
}
