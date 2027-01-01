import { expect, it } from "vitest";
import { farFirst, fillCells, half, mostSpots, reachOf } from "./scan";

function spots(places: [number, number, number][]) {
  const file = new ArrayBuffer(places.length * 32);
  const f = new Float32Array(file);
  const u = new Uint8Array(file);
  places.forEach((place, i) => {
    f.set([...place, 0.5, 1, 2], i * 8);
    u.set([10, 20, 30, 255, 255, 128, 128, 128], i * 32 + 24);
  });
  return file;
}

it("writes numbers in 16 bits", () => {
  expect([half(0), half(1), half(-2), half(0.5), half(1e9), half(1e-9)]).toEqual([
    0, 0x3c00, 0xc000, 0x3800, 0x7c00, 0,
  ]);
});

it("keeps the place and colour of a spot, and its shape along its axes", () => {
  const file = spots([[1, 2, 3]]);
  const cells = new Uint32Array(8);
  fillCells(file, 0, 1, cells);
  expect(Array.from(new Float32Array(cells.buffer, 0, 3))).toEqual([1, 2, 3]);
  expect(cells[7]).toBe(0xff1e140a);
  // Without a turn the shape is the square of each size.
  expect([cells[4]! & 0xffff, cells[5]! >>> 16, cells[6]! >>> 16].map((v) => v >> 10)).toEqual(
    [0.25, 1, 4].map((v) => half(v) >> 10),
  );
});

it("draws the farthest first", () => {
  const file = new Float32Array(
    spots([
      [0, 0, 1],
      [0, 0, 9],
      [0, 0, 5],
    ]),
  );
  const order = new Uint32Array(3);
  farFirst(file, 3, [0, 0, 1], order);
  expect([...order]).toEqual([1, 2, 0]);
  farFirst(file, 3, [0, 0, -1], order);
  expect([...order]).toEqual([0, 2, 1]);
});

it("finds the room and not the stray spots", () => {
  const places = Array.from({ length: 200 }, (_, i): [number, number, number] => [i / 100, 0, 0]);
  places[199] = [5000, 0, 0];
  const { middle, radius } = reachOf(new Float32Array(spots(places)), 200);
  expect(middle[0]).toBeCloseTo(1, 1);
  expect(radius).toBeLessThan(1);
});

it("asks little of a small phone and of a slow line", () => {
  expect([mostSpots(2, false), mostSpots(undefined, false), mostSpots(8, false), mostSpots(8, true)]).toEqual([
    300_000, 300_000, 1_000_000, 120_000,
  ]);
});

it("writes every number as the graphics chip would read it back", () => {
  const read = (bits: number) => {
    const [sign, exponent, rest] = [bits >> 15 ? -1 : 1, (bits >> 10) & 31, bits & 1023];
    if (exponent === 31) return sign * Number.POSITIVE_INFINITY;
    return exponent ? sign * 2 ** (exponent - 15) * (1 + rest / 1024) : 0;
  };
  for (const value of [1.5, -1.25, 3.140625, 65_504, -65_504, 2 ** -14, 0.333, 1000.5]) {
    const back = read(half(value));
    expect(Math.abs(back - value)).toBeLessThanOrEqual(Math.abs(value) / 1024);
  }
  // Below the smallest and above the largest, with their sign.
  expect([half(2 ** -15), half(-(2 ** -15)), half(65_536), half(-65_536)]).toEqual([0, 0x8000, 0x7c00, 0xfc00]);
});

it("turns the shape of a spot with it, and writes only the spots asked for", () => {
  const file = spots([
    [9, 9, 9],
    [1, 2, 3],
    [8, 8, 8],
  ]);
  // A quarter turn about z: what was wide in x is wide in y.
  const quarter = Math.round(Math.SQRT1_2 * 128) + 128;
  new Uint8Array(file).set([quarter, 128, 128, quarter], 32 + 28);
  const cells = new Uint32Array(24);
  fillCells(file, 1, 2, cells);
  expect([...cells.subarray(0, 8), ...cells.subarray(16)]).toEqual(Array(16).fill(0));
  expect([...new Float32Array(cells.buffer, 32, 3)]).toEqual([1, 2, 3]);
  const parts = [cells[12]! & 0xffff, cells[13]! >>> 16, cells[14]! >>> 16];
  // The squares of 1, 0.5 and 2 in this order.
  const near = (bits: number) => 2 ** (((bits >> 10) & 31) - 15) * (1 + (bits & 1023) / 1024);
  for (const [n, wanted] of [1, 0.25, 4].entries()) expect(near(parts[n]!)).toBeCloseTo(wanted, 1);
});

it("draws the farthest first along any way of looking", () => {
  const places = Array.from({ length: 40 }, (_, i): [number, number, number] => [i % 7, (i * 5) % 11, (i * 3) % 13]);
  const file = new Float32Array(spots(places));
  for (const ahead of [
    [1, 0, 0],
    [0, -1, 0],
    [0.5, 0.5, -0.7],
  ]) {
    const order = new Uint32Array(40);
    farFirst(file, 40, ahead, order);
    expect(new Set(order).size).toBe(40);
    const depth = [...order].map((i) => places[i]!.reduce((sum, part, n) => sum + part * ahead[n]!, 0));
    for (let i = 1; i < 40; i++) expect(depth[i]!).toBeLessThanOrEqual(depth[i - 1]! + 1e-3);
  }
  // All at one depth: each is still drawn once.
  const flat = new Uint32Array(5);
  farFirst(new Float32Array(spots(Array(5).fill([1, 1, 1]))), 5, [1, 0, 0], flat);
  expect([...flat].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
});

it("reaches as far as the longest side of the room, in any order of the spots", () => {
  const places = Array.from({ length: 101 }, (_, i): [number, number, number] => [
    (i * 37) % 101,
    5,
    ((i * 37) % 101) / 10,
  ]);
  const { middle, radius } = reachOf(new Float32Array(spots(places)), 101);
  expect(middle.map((part) => Math.round(part * 10) / 10)).toEqual([50, 5, 5]);
  expect(radius).toBe(45);
  expect(reachOf(new Float32Array(spots([[1, 1, 1]])), 1)).toEqual({ middle: [1, 1, 1], radius: 1e-3 });
});
