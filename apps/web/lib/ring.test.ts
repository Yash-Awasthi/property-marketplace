import { expect, it } from "vitest";
import type { Spot } from "./map-supplier";
import { isSimple, simpler, squareIn, squareKm } from "./ring";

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
