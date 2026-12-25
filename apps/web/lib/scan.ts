/** The numbers behind the scan viewer. One spot is 32 bytes, see scan-file.ts of the server. */
export const SPOT = 32;
/** Two cells of four numbers for each spot, 1024 spots in a row. */
export const ROW = 1024;

const floats = new Float32Array(1);
const bits = new Uint32Array(floats.buffer);

/** A number in 16 bits, as the graphics chip reads it. Very small ones become 0. */
export function half(value: number): number {
  floats[0] = value;
  const f = bits[0]!;
  const sign = (f >>> 16) & 0x8000;
  const exponent = ((f >>> 23) & 0xff) - 112;
  if (exponent <= 0) return sign;
  if (exponent >= 31) return sign | 0x7c00;
  return sign | (exponent << 10) | ((f >>> 13) & 0x3ff);
}

/** Writes the spots `from` to `to` as the shader reads them: place, then shape and colour. */
export function fillCells(file: ArrayBuffer, from: number, to: number, cells: Uint32Array) {
  const f = new Float32Array(file);
  const u = new Uint8Array(file);
  const words = new Uint32Array(file);
  for (let i = from; i < to; i++) {
    const [at, out] = [i * 8, i * 8];
    cells[out] = words[at]!;
    cells[out + 1] = words[at + 1]!;
    cells[out + 2] = words[at + 2]!;
    const [sx, sy, sz] = [f[at + 3]!, f[at + 4]!, f[at + 5]!];
    const turn = (n: number) => (u[i * SPOT + 28 + n]! - 128) / 128;
    const [w, x, y, z] = [turn(0), turn(1), turn(2), turn(3)];
    const m = [
      (1 - 2 * (y * y + z * z)) * sx,
      2 * (x * y + w * z) * sx,
      2 * (x * z - w * y) * sx,
      2 * (x * y - w * z) * sy,
      (1 - 2 * (x * x + z * z)) * sy,
      2 * (y * z + w * x) * sy,
      2 * (x * z + w * y) * sz,
      2 * (y * z - w * x) * sz,
      (1 - 2 * (x * x + y * y)) * sz,
    ] as const;
    const c = (a: number, b: number) => m[a]! * m[b]! + m[a + 3]! * m[b + 3]! + m[a + 6]! * m[b + 6]!;
    cells[out + 4] = half(c(0, 0)) | (half(c(0, 1)) << 16);
    cells[out + 5] = half(c(0, 2)) | (half(c(1, 1)) << 16);
    cells[out + 6] = half(c(1, 2)) | (half(c(2, 2)) << 16);
    cells[out + 7] = words[at + 6]!;
  }
}

const BUCKETS = 65_536;
/** The spots from the farthest to the nearest along `ahead`, counted into 65,536 steps. */
export function farFirst(file: Float32Array, count: number, ahead: readonly number[], order: Uint32Array) {
  const depth = new Float32Array(count);
  let [least, most] = [Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const value = ahead[0]! * file[i * 8]! + ahead[1]! * file[i * 8 + 1]! + ahead[2]! * file[i * 8 + 2]!;
    depth[i] = value;
    if (value < least) least = value;
    if (value > most) most = value;
  }
  const scale = (BUCKETS - 1) / (most - least || 1);
  const starts = new Uint32Array(BUCKETS + 1);
  const bucket = (i: number) => BUCKETS - 1 - Math.floor((depth[i]! - least) * scale);
  for (let i = 0; i < count; i++) starts[bucket(i) + 1]!++;
  for (let i = 1; i <= BUCKETS; i++) starts[i]! += starts[i - 1]!;
  for (let i = 0; i < count; i++) order[starts[bucket(i)]!++] = i;
}

/** The middle of the room and how far it reaches. A few spots far outside do not count. */
export function reachOf(file: Float32Array, count: number) {
  const step = Math.max(1, Math.floor(count / 5000));
  const list = [0, 1, 2].map((part) => {
    const values: number[] = [];
    for (let i = 0; i < count; i += step) values.push(file[i * 8 + part]!);
    return values.sort((a, b) => a - b);
  });
  const at = (part: number, share: number) => list[part]![Math.floor((list[part]!.length - 1) * share)]!;
  const middle = [0, 1, 2].map((part) => (at(part, 0.05) + at(part, 0.95)) / 2) as [number, number, number];
  const radius = Math.max(...[0, 1, 2].map((part) => (at(part, 0.95) - at(part, 0.05)) / 2), 1e-3);
  return { middle, radius };
}

/** How many spots this device should hold. The file has the most visible ones first. */
export function mostSpots(memoryGb: number | undefined, slowLine: boolean) {
  if (slowLine) return 120_000;
  return (memoryGb ?? 4) <= 4 ? 300_000 : 1_000_000;
}
