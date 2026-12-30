import { expect, test } from "vitest";
import {
  AREA_UNITS,
  type AreaUnit,
  affordable,
  buyingCost,
  convertArea,
  loan,
  numberOrText,
  readNumber,
} from "./calculators";

test("a loan with no interest is split evenly and ends at zero", () => {
  const result = loan(1_000_000, 0, 1)!;
  expect(result.monthly).toBe(83_334);
  expect(result.total).toBe(1_000_000);
  expect(result.interest).toBe(0);
  expect(result.years).toEqual([{ year: 1, principal: 1_000_000, interest: 0, balance: 0 }]);
});

test("one year with interest", () => {
  const result = loan(10_000_000, 12, 1)!;
  expect(result.monthly).toBe(888_488);
  expect(result.total).toBe(10_000_000 + result.interest);
  expect(result.years[0]!.balance).toBe(0);
});

test("every year adds up to the loan", () => {
  const result = loan(250_000_000, 8.5, 20)!;
  expect(result.years).toHaveLength(20);
  expect(result.years.reduce((sum, row) => sum + row.principal, 0)).toBe(250_000_000);
  expect(result.years.at(-1)!.balance).toBe(0);
});

test("unusable loan input gives nothing", () => {
  for (const [amount, rate, years] of [
    [0, 8, 10],
    [-1, 8, 10],
    [100, -1, 10],
    [100, 101, 10],
    [100, 8, 0],
    [100, 8, 1.5],
    [100, 8, 51],
    [Number.NaN, 8, 10],
  ] as const)
    expect(loan(amount, rate, years)).toBeNull();
});

test("buying cost rounds each charge to the paisa", () => {
  expect(buyingCost({ price: 333, stamp: 5, registration: 4, brokerage: 0, other: 10 })).toEqual({
    stamp: 17,
    registration: 13,
    brokerage: 0,
    total: 373,
  });
  expect(buyingCost({ price: 100, stamp: -5, registration: 4, brokerage: 0, other: 0 })).toBeNull();
  expect(buyingCost({ price: 0, stamp: 5, registration: 4, brokerage: 0, other: 0 })).toBeNull();
});

test("areas convert both ways", () => {
  expect(convertArea(1, "acre", "sqft")).toBe(43_560);
  expect(convertArea(1, "acre", "decimal")).toBeCloseTo(100);
  expect(convertArea(1, "hectare", "sqm")).toBeCloseTo(10_000);
  expect(convertArea(9, "sqft", "sqyd")).toBe(1);
  for (const unit of Object.keys(AREA_UNITS) as AreaUnit[])
    expect(convertArea(convertArea(12.5, unit, "sqft")!, "sqft", unit)).toBeCloseTo(12.5);
  expect(convertArea(-1, "sqft", "sqm")).toBeNull();
});

test("typed numbers", () => {
  expect(readNumber("1,200.5")).toBe(1200.5);
  expect(readNumber("१,२००")).toBe(1200);
  for (const text of ["", "-3", "1e5", "abc", "1.2.3"]) expect(readNumber(text)).toBeNull();
});

test("a typed number that cannot be read is never dropped", () => {
  expect([" ", "2015", "\u0968\u0966\u0967\u096b", "1,200", "about 2015"].map(numberOrText)).toEqual([
    null,
    2015,
    2015,
    1200,
    "about 2015",
  ]);
});

test("what a monthly payment reaches can be paid with it", () => {
  const price = affordable(30_000, 1_000_000, 8.5, 20);
  expect(price).toBe(4_450_000);
  expect(loan(price - 1_000_000, 8.5, 20)!.monthly).toBeLessThanOrEqual(30_000);
  expect(affordable(10_000, 0, 0, 10)).toBe(1_200_000);
  expect(affordable(-1, 0, 8, 20)).toBe(0);
});
