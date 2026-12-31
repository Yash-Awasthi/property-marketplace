import * as fc from "fast-check";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, api } from "./api";
import {
  area,
  askedPrice,
  day,
  dayTime,
  distance,
  duration,
  englishWords,
  fieldTime,
  latin,
  money,
  month,
  parseMoney,
  priceRange,
  sizeOf,
  time,
  typedTime,
  viewed,
} from "./format";

test("a wait is rounded up in both languages", () => {
  expect(duration(1, "en")).toBe("1 second");
  expect(duration(45, "hi")).toBe("45 सेकंड");
  expect(duration(61, "en")).toBe("2 minutes");
  expect(duration(3600, "hi")).toBe("1 घंटा");
  expect(duration(86_400, "en")).toBe("24 hours");
});

test("English words in Hindi text are found", () => {
  expect(englishWords("कीमत लिखें Enter the price")).toEqual(["Enter", "the", "price"]);
  expect(englishWords("RERA नंबर, a@b.in, ₹45 लाख")).toEqual([]);
});

test("amounts are read the way people write them", () => {
  const cases: [string, number | null][] = [
    ["45 lakh", 45_00_000],
    ["45,00,000", 45_00_000],
    ["₹ 1.25 crore", 1_25_00_000],
    ["1.2 cr", 1_20_00_000],
    ["18k", 18_000],
    ["४५ लाख", 45_00_000],
    ["1.5 करोड़", 1_50_00_000],
    ["1.5 \u0915\u0930\u094b\u095c", 1_50_00_000],
    ["1.5 \u0915\u0930\u094b\u0921", 1_50_00_000],
    ["0", 0],
    ["", null],
    ["45 lakhh", null],
    ["-5", null],
    ["about 40 lakh", null],
    ["1.2.3", null],
    ["99999999999 crore", null],
  ];
  for (const [text, rupees] of cases) {
    expect(parseMoney(text), text).toBe(rupees === null ? null : rupees * 100);
  }
});

test("a price is shortened only when nothing is hidden by it", () => {
  expect(money(45_00_000_00, "en")).toBe("₹45 lakh");
  expect(money(1_25_00_000_00, "hi")).toBe("₹1.25 करोड़");
  expect(money(45_12_345_00, "en")).toBe("₹45,12,345");
  expect(money(45_00_000_00, "en", true)).toBe("₹45,00,000");
  expect(money(99_50, "en")).toBe("₹99.50");
  expect(priceRange(18_000_00, 18_000_00, "en", true)).toBe("₹18,000 a month");
  expect(parseMoney(money(62_50_000_00, "en"))).toBe(62_50_000_00);
});

test("sizes and times are shown for India", () => {
  expect(area(87_120, "en", true)).toBe("2 acre");
  expect(area(1450, "hi")).toBe("1,450 वर्ग फुट");
  expect(dayTime("2026-01-01T20:00:00Z", "en")).toContain("2 Jan");
});

test("farmland is in acres, and a plot of the same size is not", () => {
  expect(sizeOf({ type: "farmland", areaSqft: 87_120 }, "en")).toBe("2 acre");
  expect(sizeOf({ type: "plot", areaSqft: 87_120 }, "hi")).toBe("87,120 वर्ग फुट");
});

test("a project shows the price it starts at", () => {
  expect(askedPrice("project", 30_00_000_00, 45_00_000_00, "en")).toBe("From ₹30 lakh");
  expect(askedPrice("flat", 30_00_000_00, 45_00_000_00, "hi")).toBe("₹30 लाख से ₹45 लाख");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("a cancelled or cut-off answer is an error, never empty data", async () => {
  vi.stubGlobal("document", { documentElement: { lang: "en" } });
  const broken = { ok: true, status: 200, json: () => Promise.reject(new DOMException("stopped", "AbortError")) };
  vi.stubGlobal("fetch", async () => broken);
  await expect(api("/me")).rejects.toBeInstanceOf(ApiError);
  const stop = new AbortController();
  stop.abort();
  await expect(api("/me", { signal: stop.signal })).rejects.toThrow("stopped");
});

test("a change without an answer is repeated with the same key", async () => {
  vi.stubGlobal("document", { documentElement: { lang: "en" } });
  const keys: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, request: { headers: Record<string, string> }) => {
    keys.push(request.headers["idempotency-key"]!);
    if (keys.length === 1) throw new TypeError("network");
    return { ok: true, status: 200, json: async () => ({ id: 1 }) };
  });
  expect(await api("/offers", { method: "POST", body: {} })).toEqual({ id: 1 });
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});

test("a date and time field is in India time, also across midnight", () => {
  expect(typedTime("2026-01-02T10:00")).toBe("2026-01-02T04:30:00.000Z");
  expect(typedTime("2026-01-01T03:00")).toBe("2025-12-31T21:30:00.000Z");
  expect(fieldTime(new Date("2025-12-31T21:30:00Z"))).toBe("2026-01-01T03:00");
  expect(dayTime(typedTime("2026-01-02T10:00"), "en")).toContain("10:00");
});

test("a price at the edge of a lakh and of a crore", () => {
  expect(money(99_999_00, "en")).toBe("₹99,999");
  expect(money(1_00_000_00, "en")).toBe("₹1 lakh");
  expect(money(99_99_000_00, "en")).toBe("₹99.99 lakh");
  expect(money(99_99_999_00, "en")).toBe("₹99,99,999");
  expect(money(1_00_00_000_00, "en")).toBe("₹1 crore");
  expect(money(1_00_00_000_00, "hi")).toBe("₹1 करोड़");
  expect(money(1_00_000_00, "hi")).toBe("₹1 लाख");
  expect(money(1234_00_00_000_00, "en")).toBe("₹1,234 crore");
  expect(money(45_00_000_50, "en")).toBe("₹45,00,000.50");
});

test("whatever a price is, what is shown can be typed back and is the same price", () =>
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 10_000_000_000 }),
      fc.constantFrom("en" as const, "hi" as const),
      (rupees, lang) => {
        expect(parseMoney(money(rupees * 100, lang))).toBe(rupees * 100);
        expect(parseMoney(money(rupees * 100, lang, true))).toBe(rupees * 100);
      },
    ),
    { numRuns: 1000 },
  ));

test("a range of prices, for a month and for a bed", () => {
  expect(priceRange(18_000_00, 20_000_00, "en", true)).toBe("₹18,000 to ₹20,000 a month");
  expect(priceRange(18_000_00, 20_000_00, "hi", true)).toBe("₹18,000 से ₹20,000 प्रति माह");
  expect(priceRange(45_00_000_00, 50_00_000_00, "en")).toBe("₹45 lakh to ₹50 lakh");
  expect(priceRange(6_000_00, 6_000_00, "en", "bed")).toBe("₹6,000 a bed");
  expect(priceRange(6_000_00, 6_000_00, "hi", "bed")).toBe("₹6,000 प्रति बेड");
  expect(askedPrice("pg", 6_000_00, 9_000_00, "en", true)).toBe("₹6,000 to ₹9,000 a bed");
  expect(askedPrice("flat", 6_000_00, 6_000_00, "en", true)).toBe("₹6,000 a month");
  expect(askedPrice("flat", 45_00_000_00, 45_00_000_00, "en")).toBe("₹45 lakh");
  expect(askedPrice("project", 45_00_000_00, 90_00_000_00, "hi")).toBe("₹45 लाख से शुरू");
});

test("farmland from half an acre on is in acres", () => {
  expect(area(21_780, "en", true)).toBe("0.5 acre");
  expect(area(21_779, "en", true)).toBe("21,779 sq ft");
  expect(area(54_450, "hi", true)).toBe("1.25 एकड़");
  expect(area(1234.6, "en")).toBe("1,235 sq ft");
});

test("days and times are those of India on every device", () => {
  vi.setSystemTime("2026-10-01T00:00:00Z");
  // Half past one at night there, and still the day before in London.
  const night = "2026-08-31T20:00:00Z";
  expect(day(night, "en")).toBe("1 Sept 2026");
  expect(month(night, "en")).toBe("September 2026");
  expect(time(night, "en")).toMatch(/^1:30\sam$/i);
  expect(dayTime(night, "en")).toMatch(/^Tue,? 1 Sept,? 1:30\sam$/i);
  expect(day(new Date(night), "hi")).toContain("2026");
  expect(englishWords(dayTime(night, "hi")).filter((word) => !/^[ap]m$/i.test(word))).toEqual([]);
});

test("distances and counts of people", () => {
  expect(distance(4, "en")).toBe("0 m");
  expect(distance(444, "en")).toBe("440 m");
  expect(distance(949, "hi")).toBe("950 मी.");
  expect(distance(950, "en")).toBe("1 km");
  expect(distance(12_345, "hi")).toBe("12.3 कि.मी.");
  expect(viewed(1, "en")).toBe("1 view");
  expect(viewed(2, "en")).toBe("2 views");
  expect(viewed(1, "hi")).toBe("1 व्यक्ति ने देखा");
  expect(viewed(0, "hi")).toBe("0 लोगों ने देखा");
});

test("a wait at each edge of a unit", () => {
  expect(duration(0, "en")).toBe("1 second");
  expect(duration(59, "en")).toBe("59 seconds");
  expect(duration(60, "en")).toBe("1 minute");
  expect(duration(3599, "en")).toBe("60 minutes");
  expect(duration(3600, "en")).toBe("1 hour");
  expect(duration(3601, "hi")).toBe("2 घंटे");
});

test("more ways to write an amount, and none that is taken for another", () => {
  for (const [text, rupees] of [
    ["45 lac", 45_00_000],
    ["45 lacs", 45_00_000],
    ["45l", 45_00_000],
    ["2 crores", 2_00_00_000],
    ["18 हज़ार", 18_000],
    ["18 हजार", 18_000],
    ["1.", null],
    [".5", null],
    ["45 lakh crore", null],
    ["5 cl", null],
  ] as const) {
    expect(parseMoney(text), text).toBe(rupees === null ? null : rupees * 100);
  }
  expect(latin("०१२३४५६७८९")).toBe("0123456789");
});

test("addresses are no English words in a Hindi text", () => {
  expect(englishWords("देखें https://example.in/some/page और http://example.in/page")).toEqual([]);
  expect(englishWords("लिखें help.desk@example.in पर")).toEqual([]);
  expect(englishWords("RERA, UPI, YouTube और GST")).toEqual([]);
});

test("a time says its year when it is not this one, by the clock of India", () => {
  // Half an hour into 2027 there, and still 2026 in London.
  vi.setSystemTime("2026-12-31T19:00:00Z");
  const same = dayTime("2027-01-15T10:00:00Z", "en");
  expect(same).toMatch(/^Fri,? 15 Jan,? 3:30\spm$/i);
  const before = dayTime("2026-01-15T10:00:00Z", "en");
  expect(before).toMatch(/^Thu,? 15 Jan,? 2026,? 3:30\spm$/i);
  expect(dayTime("2026-12-31T18:29:00Z", "en")).toMatch(/2026,? 11:59\spm$/i);
  expect(dayTime("2026-12-31T18:30:00Z", "en")).toMatch(/^Fri,? 1 Jan,? 12:00\sam$/i);
  expect(dayTime("2028-02-29T10:00:00Z", "hi")).toContain("2028");
});
