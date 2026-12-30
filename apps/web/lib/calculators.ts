import { latin } from "./format";

// Money is in paise. Every function returns null for input it cannot use.

const valid = (...values: number[]) => values.every((value) => Number.isFinite(value) && value >= 0);
const safe = (value: number) => (Number.isSafeInteger(value) ? value : null);

export interface YearRow {
  year: number;
  principal: number;
  interest: number;
  balance: number;
}

export interface Loan {
  monthly: number;
  total: number;
  interest: number;
  years: YearRow[];
}

export function loan(principal: number, yearlyPercent: number, years: number): Loan | null {
  if (!valid(principal, yearlyPercent, years) || principal <= 0 || yearlyPercent > 100) return null;
  if (!Number.isInteger(years) || years < 1 || years > 50) return null;
  const months = years * 12;
  const rate = yearlyPercent / 1200;
  const exact = rate === 0 ? principal / months : (principal * rate) / -Math.expm1(-months * Math.log1p(rate));
  const monthly = Math.ceil(exact);
  if (!Number.isSafeInteger(monthly)) return null;

  const rows: YearRow[] = [];
  let balance = Math.round(principal);
  let total = 0;
  for (let year = 1; year <= years; year++) {
    const row = { year, principal: 0, interest: 0, balance: 0 };
    for (let month = (year - 1) * 12 + 1; month <= year * 12; month++) {
      const interest = Math.round(balance * rate);
      // The last payment takes up what rounding left over.
      const repaid = month === months ? balance : Math.min(balance, monthly - interest);
      balance -= repaid;
      row.principal += repaid;
      row.interest += interest;
    }
    row.balance = balance;
    total += row.principal + row.interest;
    rows.push(row);
  }
  if (!Number.isSafeInteger(total)) return null;
  return { monthly, total, interest: total - Math.round(principal), years: rows };
}

/** The price in rupees that a monthly payment and savings reach, rounded down so that it is never too much. */
export function affordable(monthly: number, savings: number, yearlyPercent: number, years: number): number {
  if (!valid(monthly, savings, yearlyPercent, years)) return 0;
  const months = years * 12;
  const rate = yearlyPercent / 1200;
  const borrowed = rate === 0 ? monthly * months : (monthly * -Math.expm1(-months * Math.log1p(rate))) / rate;
  return Math.floor((borrowed + savings) / 50_000) * 50_000;
}

export function buyingCost(input: {
  price: number;
  stamp: number;
  registration: number;
  brokerage: number;
  other: number;
}) {
  const { price, stamp, registration, brokerage, other } = input;
  if (!valid(price, stamp, registration, brokerage, other) || price <= 0) return null;
  if (Math.max(stamp, registration, brokerage) > 100) return null;
  const share = (percent: number) => Math.round((price * percent) / 100);
  const parts = { stamp: share(stamp), registration: share(registration), brokerage: share(brokerage) };
  const total = safe(price + parts.stamp + parts.registration + parts.brokerage + other);
  return total === null ? null : { ...parts, total };
}

/** Square feet in one of each unit. */
export const AREA_UNITS = {
  sqft: 1,
  sqm: 1 / 0.09290304,
  sqyd: 9,
  decimal: 435.6,
  acre: 43_560,
  hectare: 10_000 / 0.09290304,
} as const;

export type AreaUnit = keyof typeof AREA_UNITS;

export function convertArea(value: number, from: AreaUnit, to: AreaUnit): number | null {
  if (!valid(value)) return null;
  const result = (value * AREA_UNITS[from]) / AREA_UNITS[to];
  return Number.isFinite(result) ? result : null;
}

/** For the server: null when left empty, and what is no number goes as typed, so that it is refused and not lost. */
export const numberOrText = (text: string) => (text.trim() ? (readNumber(text) ?? text) : null);

/** A plain number as typed, commas allowed. */
export function readNumber(text: string): number | null {
  const plain = latin(text).replace(/[,\s]/g, "");
  return /^(\d+(\.\d*)?|\.\d+)$/.test(plain) && Number.isFinite(Number(plain)) ? Number(plain) : null;
}
