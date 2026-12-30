import { expect, test } from "vitest";
import { isDue } from "../src/schedule.ts";

test("a task of the night waits for it, and catches up by day after a missed night", () => {
  const task = { name: "figures", every: 86_400, limit: 60, run: async () => {}, night: true };
  const last = (hours: number, failed = false) => ({
    name: "figures",
    mark: null,
    age: hours * 3600,
    ended: true,
    failed,
  });
  expect(isDue(task, last(25), 14)).toBe(false);
  expect(isDue(task, last(25), 2)).toBe(true);
  expect(isDue(task, last(3), 2)).toBe(false);
  expect(isDue(task, last(37), 14)).toBe(true);
  expect(isDue(task, last(1, true), 14)).toBe(true);
  expect(isDue(task, undefined, 14)).toBe(true);
});
