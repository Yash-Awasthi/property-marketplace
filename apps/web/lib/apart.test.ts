import * as fc from "fast-check";
import { expect, test } from "vitest";
import { apart, type Label } from "./apart.ts";

const label = (x: number, y: number): Label => ({ x, y, width: 80, height: 34 });
const covers = (a: Label, b: Label) =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2;

test("labels with room around them stay where they are", () => {
  expect(apart([])).toEqual([]);
  expect(apart([label(0, 0), label(100, 0), label(0, 50)])).toEqual([0, 0, 0]);
});

test("labels that touch, or share one place, end up clear of each other", () => {
  const labels = [label(0, 0), label(20, 29), label(0, 0), label(0, 0), label(70, 10), label(-60, 20)];
  const moves = apart(labels);
  const after = labels.map((one, index) => ({ ...one, y: one.y + moves[index]! }));
  for (const [index, one] of after.entries())
    for (const other of after.slice(index + 1)) expect(covers(one, other)).toBe(false);
  expect(moves).toContain(0);
});

test("a label moves by the shorter way, and just as far as it must", () => {
  // The lower one keeps its place, and four pixels stay between two.
  expect(apart([label(0, 0), label(0, 30)])).toEqual([-8, 0]);
  expect(apart([label(0, 30), label(0, 0)])).toEqual([0, -8]);
  expect(apart([label(0, -38), label(0, 0)])).toEqual([0, 0]);
  expect(apart([label(0, -37), label(0, 0)])).toEqual([-1, 0]);
  // Beside each other with exactly the gap, and one pixel closer.
  expect(apart([label(84, 0), label(0, 0)])).toEqual([0, 0]);
  expect(apart([label(83, -1), label(0, 0)])).toEqual([-37, 0]);
  // The third one goes below where that is nearer than above both.
  expect(apart([label(0, 0), label(0, -10), { ...label(0, -12), height: 10 }])).toEqual([0, -28, 26]);
});

test("whatever stands on a map, no label covers another and the lowest stays", () => {
  const size = fc.record({
    x: fc.integer({ min: 0, max: 300 }),
    y: fc.integer({ min: 0, max: 300 }),
    width: fc.integer({ min: 20, max: 120 }),
    height: fc.integer({ min: 10, max: 40 }),
  });
  return fc.assert(
    fc.property(fc.array(size, { minLength: 1, maxLength: 12 }), (labels) => {
      const moves = apart(labels);
      const after = labels.map((one, index) => ({ ...one, y: one.y + moves[index]! }));
      for (const [index, a] of after.entries())
        for (const b of after.slice(index + 1)) {
          const beside = Math.abs(a.x - b.x) >= (a.width + b.width) / 2 + 4;
          expect(beside || a.y <= b.y - b.height - 4 || b.y <= a.y - a.height - 4).toBe(true);
        }
      const lowest = labels.reduce((found, one, index) => (one.y > labels[found]!.y ? index : found), 0);
      expect(moves[lowest]).toBe(0);
    }),
  );
});
