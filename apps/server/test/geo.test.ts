import { expect, test } from "vitest";
import { isSimple, type Point, repeatsCorner } from "../src/geo.ts";

const at = (...corners: [number, number][]): Point[] => corners.map(([x, y]) => [81.6 + x * 0.0001, 21.2 + y * 0.0001]);

test.each<[string, Point[], boolean]>([
  ["a square", at([0, 0], [4, 0], [4, 4], [0, 4]), true],
  ["a shape with a corner on a straight side", at([0, 0], [2, 0], [4, 0], [4, 4], [0, 4]), true],
  ["a shape like an L", at([0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]), true],
  ["a bow tie", at([0, 0], [4, 4], [4, 0], [0, 4]), false],
  ["a side that runs back over itself", at([0, 0], [4, 0], [2, 0], [2, 4]), false],
  ["two sides that lie on each other", at([0, 0], [4, 0], [4, 2], [3, 0], [1, 0], [0, 2]), false],
  ["a corner that touches another side", at([0, 0], [4, 0], [4, 4], [2, 0], [0, 4]), false],
  ["three corners in one line", at([0, 0], [2, 0], [4, 0]), false],
])("%s", (_name, ring, simple) => {
  expect(isSimple(ring)).toBe(simple);
  // The order in which the corners were tapped makes no difference.
  expect(isSimple([...ring].reverse())).toBe(simple);
  expect(isSimple([...ring.slice(1), ring[0]!])).toBe(simple);
});

test("a corner given twice is found, also when the shape was closed by hand", () => {
  const square = at([0, 0], [4, 0], [4, 4], [0, 4]);
  expect(repeatsCorner(square)).toBe(false);
  expect(repeatsCorner([...square, square[0]!])).toBe(true);
  expect(repeatsCorner([...square, [square[1]![0] + 1e-9, square[1]![1]]])).toBe(true);
});
