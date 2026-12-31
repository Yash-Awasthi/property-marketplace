import { expect, it } from "vitest";
import { isBusiness, ratesOf } from "./commercial";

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

it("leaves out a size that is none, and names the smallest kind first", () => {
  const odd = { carpetSqft: 0, builtUpSqft: "1200" };
  expect(ratesOf(RENT, 1000, odd).map((rate) => rate.sqft)).toEqual([1000]);
  expect(ratesOf(RENT, 1000, { carpetSqft: -5, builtUpSqft: null }).map((rate) => rate.sqft)).toEqual([1000]);
  // The size of the listing has no kind, so it comes last.
  expect(ratesOf(RENT, 500, { builtUpSqft: 1200, carpetSqft: 1000 }).map((rate) => rate.kind)).toEqual([
    "carpet",
    "built_up",
    null,
  ]);
  expect(ratesOf(RENT, 900, { areaKind: "carpet", builtUpSqft: 1200 }).map((rate) => rate.kind)).toEqual([
    "carpet",
    "built_up",
  ]);
});

it("knows what a business looks for", () => {
  const types = ["home", "flat", "building", "commercial_unit", "plot", "farmland", "project", "pg"];
  expect(types.filter(isBusiness)).toEqual(["building", "commercial_unit"]);
});
