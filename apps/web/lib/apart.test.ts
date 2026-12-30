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
