import { afterEach, expect, test, vi } from "vitest";
import { ApiError, api } from "./api";
import {
  area,
  askedPrice,
  dayTime,
  duration,
  englishWords,
  fieldTime,
  money,
  parseMoney,
  priceRange,
  sizeOf,
  typedTime,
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

afterEach(() => vi.unstubAllGlobals());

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
