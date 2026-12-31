import * as fc from "fast-check";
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

test("a loan at the edges of what is taken", () => {
  expect(loan(1_000_000, 100, 1)).not.toBeNull();
  expect(loan(1_000_000, 100.01, 1)).toBeNull();
  expect(loan(1_000_000, 9, 50)).not.toBeNull();
  for (const years of [0, 51, 1.5, -1]) expect(loan(1_000_000, 9, years), String(years)).toBeNull();
  expect(loan(0, 9, 5)).toBeNull();
  // Larger than a computer can count exactly.
  expect(loan(Number.MAX_SAFE_INTEGER * 100, 9, 1)).toBeNull();
  expect(loan(Number.MAX_SAFE_INTEGER, 20, 50)).toBeNull();
});

test("whatever is borrowed, every rupee is paid back once and the months are what was said", () =>
  fc.assert(
    fc.property(
      fc.integer({ min: 1_00_000_00, max: 10_00_00_000_00 }),
      fc.integer({ min: 0, max: 2000 }).map((percent) => percent / 100),
      fc.integer({ min: 1, max: 30 }),
      (principal, percent, years) => {
        const result = loan(principal, percent, years)!;
        expect(result.years).toHaveLength(years);
        expect(result.years.reduce((sum, row) => sum + row.principal, 0)).toBe(principal);
        expect(result.years.reduce((sum, row) => sum + row.interest, 0)).toBe(result.interest);
        expect(result.total).toBe(principal + result.interest);
        // Each month is rounded to the paisa, and the last one takes up the difference.
        expect(Math.abs(result.total - result.monthly * years * 12)).toBeLessThan(principal / 100);
        expect(result.years.at(-1)!.balance).toBe(0);
        const left = [principal, ...result.years.map((row) => row.balance)];
        for (let at = 1; at < left.length; at++) expect(left[at]!).toBeLessThanOrEqual(left[at - 1]!);
      },
    ),
  ));

test("each year of a loan holds twelve payments", () => {
  // 1,000 for a month of 10 at 12 percent a year, worked out by hand to the paisa.
  const { monthly, years } = loan(12_000_00, 12, 2)!;
  let left = 12_000_00;
  for (const row of years) {
    let [interest, principal] = [0, 0];
    for (let month = 0; month < 12; month++) {
      const part = Math.round(left * 0.01);
      const back = Math.min(left, monthly - part);
      interest += part;
      principal += back;
      left -= back;
    }
    expect(row).toMatchObject({ interest, principal, balance: left });
  }
});

test("the cost of buying at the edges", () => {
  const all = { price: 100_00, stamp: 100, registration: 100, brokerage: 100, other: 7 };
  expect(buyingCost(all)).toEqual({ stamp: 100_00, registration: 100_00, brokerage: 100_00, total: 400_07 });
  for (const part of ["stamp", "registration", "brokerage"]) {
    expect(buyingCost({ ...all, stamp: 0, registration: 0, brokerage: 0, [part]: 100.5 }), part).toBeNull();
  }
  expect(buyingCost({ ...all, price: 0 })).toBeNull();
  expect(buyingCost({ ...all, price: Number.MAX_SAFE_INTEGER })).toBeNull();
});

test("numbers with a point in any place", () => {
  for (const [text, number] of [
    ["12.", 12],
    ["12.345", 12.345],
    [".25", 0.25],
    ["1,23,456.5", 123_456.5],
    ["1.2.3", null],
    [".", null],
    ["", null],
    ["-5", null],
    ["1e5", null],
    ["9".repeat(400), null],
  ] as const) {
    expect(readNumber(text), text).toBe(number);
  }
});
