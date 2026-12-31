import { expect, it } from "vitest";
import type { Spot } from "./map-supplier";
import { between, isSimple, simpler, squareIn, squareKm } from "./ring";

const square: Spot[] = [
  [81, 22],
  [82, 22],
  [82, 21],
  [81, 21],
];

it("knows a shape whose lines cross", () => {
  expect(isSimple(square)).toBe(true);
  expect(isSimple([square[0]!, square[2]!, square[1]!, square[3]!])).toBe(false);
  expect(isSimple(square.slice(0, 3))).toBe(true);
});

it("measures on the ground, whichever way the corners run", () => {
  expect(squareKm(square)).toBeGreaterThan(11_300);
  expect(squareKm(square)).toBeLessThan(11_600);
  expect(squareKm(square.toReversed())).toBeCloseTo(squareKm(square), 5);
});

it("puts a square inside a view of any form", () => {
  for (const view of [
    [81, 21, 82, 21.1],
    [81, 21, 81.1, 22],
  ] as [number, number, number, number][]) {
    const ring = squareIn(view);
    expect(isSimple(ring)).toBe(true);
    for (const [lng, lat] of ring) {
      expect(lng > view[0] && lng < view[2] && lat > view[1] && lat < view[3]).toBe(true);
    }
  }
});

it("leaves out corners without letting the lines cross", () => {
  const round: Spot[] = Array.from({ length: 60 }, (_, index) => {
    const [turn, far] = [(index / 60) * 2 * Math.PI, index % 2 ? 1 : 0.8];
    return [81 + far * Math.cos(turn), 21 + far * Math.sin(turn)];
  });
  const less = simpler(round, 16);
  expect(less).toHaveLength(16);
  expect(isSimple(less)).toBe(true);
  expect(simpler(square, 16)).toEqual(square);
});

it("counts a corner on another side as crossing", () => {
  const touches: Spot[] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [2, 0],
    [0, 4],
  ];
  expect(isSimple(touches)).toBe(false);
  expect(isSimple(touches.toReversed())).toBe(false);
  const beside = touches.with(3, [2, 1]);
  expect(isSimple(beside)).toBe(true);
});

it("knows the size of a square kilometre here and farther north", () => {
  const km = (lng: number, lat: number): Spot[] => {
    const [across, up] = [1 / (111.32 * Math.cos((lat * Math.PI) / 180)), 1 / 110.57];
    return [
      [lng, lat],
      [lng + across, lat],
      [lng + across, lat + up],
      [lng, lat + up],
    ];
  };
  for (const [lng, lat] of [
    [81.6, 21.2],
    [77.2, 28.6],
    [77.5, 34.1],
  ] as const) {
    expect(squareKm(km(lng, lat))).toBeCloseTo(1, 2);
  }
});

it("leaves out the corner that tells least first", () => {
  const shape: Spot[] = [
    [0, 0],
    [5, 0.01],
    [10, 0],
    [10, 10],
    [5, 12],
    [0, 10],
  ];
  expect(simpler(shape, 5)).toEqual(shape.toSpliced(1, 1));
  expect(simpler(shape, 4)).toEqual([shape[0], shape[2], shape[3], shape[5]]);
  expect(simpler(shape, 6)).toBe(shape);
});

it("puts the square in the middle, as high as it is wide on the ground", () => {
  const [a, b, c] = squareIn([80, 20, 84, 22]);
  expect(between(a!, c!)).toEqual([82, 21]);
  const flat = Math.cos((21 * Math.PI) / 180);
  expect((b![0] - a![0]) * flat).toBeCloseTo(2 * 0.29 * 2, 6);
  expect(b![1] - c![1]).toBeCloseTo(2 * 0.29 * 2, 6);
  // In a narrow view the width decides.
  const [left, right] = squareIn([80, 20, 81, 29]);
  expect((right![0] - left![0]) / 1).toBeCloseTo(0.58, 6);
  expect(between([80, 20], [81, 23])).toEqual([80.5, 21.5]);
});
