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
