import { expect, it } from "vitest";
import { ratesOf } from "./commercial";

const RENT = { low: 60_000_00, high: 90_000_00 };

it("works out the rent for each square foot on every kind of area", () => {
  const rates = ratesOf(RENT, 1500, { areaKind: "super_built_up", carpetSqft: 1000, builtUpSqft: 1200 });
  expect(rates).toEqual([
    { kind: "carpet", sqft: 1000, low: 6000, high: 9000 },
    { kind: "built_up", sqft: 1200, low: 5000, high: 7500 },
    { kind: "super_built_up", sqft: 1500, low: 4000, high: 6000 },
  ]);
});

it("counts the size of the listing once when its kind is given twice", () => {
  expect(ratesOf(RENT, 1000, { areaKind: "carpet", carpetSqft: 990 }).map((rate) => [rate.kind, rate.sqft])).toEqual([
    ["carpet", 1000],
  ]);
});

it("does not claim a kind that nobody gave", () => {
  expect(ratesOf(RENT, 1000, {}).map((rate) => rate.kind)).toEqual([null]);
  expect(ratesOf(RENT, 0, {})).toEqual([]);
});
