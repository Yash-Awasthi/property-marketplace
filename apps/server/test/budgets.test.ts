import { expect, test } from "vitest";
import { sayable } from "../src/clock/budgets.ts";

test("a budget is an amount that people say", () => {
  expect([23_40_000, 48_10_000, 97_00_000, 8_900, 17_400, 1].map(sayable)).toEqual([
    25_00_000, 50_00_000, 1_00_00_000, 10_000, 15_000, 1,
  ]);
});
