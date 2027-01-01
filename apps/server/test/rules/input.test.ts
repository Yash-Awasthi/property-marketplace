import { Readable } from "node:stream";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { hasAadhaarNumber, isAadhaarCard, isMasked, verhoeff } from "../../src/identity-number.ts";
import { addressOf } from "../../src/limits.ts";
import { cursor, page, search } from "../../src/pages.ts";
import { stateRules } from "../../src/state-rules.ts";
import { keepable } from "../../src/unkept-text.ts";

// Numbers of identity cards ------------------------------------------------

/** The example of the authority itself. */
const NUMBER = "234123412346";
const checked = fc
  .tuple(fc.integer({ min: 2, max: 9 }), fc.stringMatching(/^\d{10}$/))
  .map(([first, rest]) => `${first}${rest}`)
  .map(
    (eleven) =>
      Array.from("0123456789")
        .map((last) => eleven + last)
        .find(verhoeff)!,
  );

test("the last digit proves a number, and no single wrong or swapped digit passes", async () => {
  expect(verhoeff("2363")).toBe(true);
  expect(verhoeff("2364")).toBe(false);
  expect(verhoeff(NUMBER)).toBe(true);
  await fc.assert(
    fc.property(checked, fc.nat(11), fc.integer({ min: 1, max: 9 }), (number, at, more) => {
      const digit = (Number(number[at]) + more) % 10;
      expect(verhoeff(number.slice(0, at) + digit + number.slice(at + 1))).toBe(false);
      const next = Math.min(at, 10);
      if (number[next] === number[next + 1]) return;
      const swapped = number.slice(0, next) + number[next + 1] + number[next] + number.slice(next + 2);
      expect(verhoeff(swapped)).toBe(false);
    }),
  );
});

test("a number is found however it is written, and only when it is one", async () => {
  for (const text of [
    `No. ${NUMBER}.`,
    "2341 2341 2346",
    "2341-2341-2346",
    "२३४१ २३४१ २३४६",
    "Asha, 2341 2341 2346, Raipur",
  ]) {
    expect(hasAadhaarNumber(text), text).toBe(true);
  }
  for (const text of [
    "2341 2341 2347",
    // It never starts with 0 or 1.
    "0341 2341 2346",
    "1341 2341 2346",
    "2341 2341-2346",
    // A part of the 16 digits of a virtual ID, of a longer number, or a phone with its country.
    "2341 2341 2346 1234",
    "9999 2341 2341 2346",
    "72341234123461",
    `+${NUMBER}`,
    "khasra 234/1, 2341 sq ft",
    "",
  ]) {
    expect(hasAadhaarNumber(text), text).toBe(false);
  }
  await fc.assert(
    fc.property(checked, fc.constantFrom("", " ", "-"), (number, mark) => {
      expect(hasAadhaarNumber(`ID: ${number.match(/\d{4}/g)!.join(mark)} .`)).toBe(true);
    }),
  );
});

test("a number with its first digits hidden", () => {
  for (const text of ["XXXX XXXX 1234", "xxxxxxxx1234", "****-****-1234", "XXXX XXXX १२३४"]) {
    expect(isMasked(text), text).toBe(true);
  }
  for (const text of ["XXXX 1234", "XXXX XXXX 12345", "XXXX XXXX 123", "2341 2341 2346"]) {
    expect(isMasked(text), text).toBe(false);
  }
});

test("the everyday word makes a card only of a file sent as one", () => {
  expect(isAadhaarCard("Unique Identification Authority of India", false)).toBe(true);
  expect(isAadhaarCard("मेरा आधार, मेरी पहचान", false)).toBe(true);
  const deed = "The seller, Aadhaar seen, sells on the आधार of this deed";
  expect(isAadhaarCard(deed, false)).toBe(false);
  expect(isAadhaarCard(deed, true)).toBe(true);
  expect(isAadhaarCard("XXXX XXXX 1234", false)).toBe(false);
  expect(isAadhaarCard("XXXX XXXX 1234", true)).toBe(true);
  expect(isAadhaarCard("Government of India XXXX XXXX 1234", false)).toBe(true);
  expect(isAadhaarCard("Government of India, passport", true)).toBe(false);
});

// Pages of a list ----------------------------------------------------------

const ID = "00000000-0000-4000-8000-000000000001";
const AT = "2026-01-02T03:04:05.123456Z";
const row = (n: number, cursorAt: string | null = AT) => ({ id: `row-${n}`, n, cursorAt });

test("a page says where the next one starts, and the last page says nothing", () => {
  const three = [row(1), row(2), row(3)];
  expect(page(three, 2)).toEqual({
    items: [
      { id: "row-1", n: 1 },
      { id: "row-2", n: 2 },
    ],
    next: `${AT}_row-2`,
  });
  expect(page(three, 3)).toMatchObject({ items: [{ n: 1 }, { n: 2 }, { n: 3 }], next: null });
  expect(page([], 3)).toEqual({ items: [], next: null });
  expect(page([row(1, null), row(2)], 1).next).toBe("_row-1");
});

test("a place in a list is read only in the form in which it was given", () => {
  expect(cursor.parse(`${AT}_${ID}`)).toEqual({ at: AT, id: ID });
  expect(cursor.parse(`_${ID}`)).toEqual({ at: null, id: ID });
  for (const wrong of [
    "",
    ID,
    `${AT}_`,
    `${AT}_${ID.slice(1)}`,
    `2026-01-02_${ID}`,
    `${AT}_${"-".repeat(36)}`,
    `x${AT}_${ID}`,
  ]) {
    expect(cursor.safeParse(wrong).success, wrong).toBe(false);
  }
});

test("a search is cut at its ends and has a limit", () => {
  expect(search.parse("  raipur ")).toBe("raipur");
  expect(search.safeParse("x".repeat(80)).success).toBe(true);
  expect(search.safeParse("x".repeat(81)).success).toBe(false);
});

// Text that the database cannot keep ---------------------------------------

const refusedField = (input: unknown) => {
  try {
    keepable(input);
  } catch (error) {
    return Object.keys((error as { fields: object }).fields);
  }
  return null;
};

test("a null character is refused with the name of its field", () => {
  expect(refusedField({ name: "Asha\0" })).toEqual(["name"]);
  expect(refusedField({ property: { identity: { house: "\0" } } })).toEqual(["property.identity.house"]);
  expect(refusedField({ list: ["a", "b\0"] })).toEqual(["list.1"]);
  expect(refusedField({ "bad\0name": 1 })).toEqual(["name"]);
  expect(refusedField({ facts: { "bad\0name": 1 } })).toEqual(["facts"]);
  for (const fine of [undefined, null, "a\0b", 5, {}, { a: null, b: 5, c: true, d: "ठीक 🏠" }]) {
    expect(refusedField(fine)).toBeNull();
  }
});

test("half of a cut emoji becomes the sign for an unknown character, at any depth", () => {
  const body = { note: "home \ud83c", list: [{ text: "\udfe0 home" }], whole: "🏠" };
  keepable(body);
  expect(body).toEqual({ note: "home \ufffd", list: [{ text: "\ufffd home" }], whole: "🏠" });
});

test("bytes and streams are left alone, and a very deep body does not end the server", () => {
  const bytes = Buffer.from("a\0b");
  const stream = Readable.from(["a\0b"]);
  expect(refusedField(bytes)).toBeNull();
  expect(refusedField(stream)).toBeNull();
  expect(refusedField({ bytes, stream })).toBeNull();
  let deep: object = { end: "\0" };
  for (let n = 0; n < 50_000; n++) deep = { a: deep };
  expect(refusedField(deep)).toHaveLength(1);
});

test("whatever is sent, what is left can be kept", async () => {
  await fc.assert(
    fc.property(fc.object({ values: [fc.string({ unit: "binary" }), fc.integer(), fc.constant(null)] }), (body) => {
      if (refusedField(body)) return;
      const text = JSON.stringify(body);
      expect(text).not.toContain("\\u0000");
      const strings = (value: unknown): string[] =>
        typeof value === "string"
          ? [value]
          : value && typeof value === "object"
            ? Object.values(value).flatMap(strings)
            : [];
      expect(strings(body).every((one) => one.isWellFormed())).toBe(true);
    }),
  );
});

// Who counts as one visitor ------------------------------------------------

test("a home with IPv6 is one address, however it changes its last half", () => {
  const of = (ip: string) => addressOf({ ip });
  expect(of("49.36.1.2")).toBe("49.36.1.2");
  expect(of("::ffff:49.36.1.2")).toBe("49.36.1.2");
  expect(of("2401:4900:1c2d:3e4f:1:2:3:4")).toBe("2401:4900:1c2d:3e4f");
  expect(of("2401:4900:1c2d:3e4f:aaaa:bbbb:cccc:dddd")).toBe("2401:4900:1c2d:3e4f");
  expect(of("2401:4900:1c2d:3e50::1")).toBe("2401:4900:1c2d:3e50");
  expect(of("2401:4900::1")).toBe("2401:4900:0:0");
  expect(of("::1")).toBe("0:0:0:0");
  expect(of("2401::3e4f:1:2:3:4")).toBe("2401:0:0:3e4f");
});

// Rules of a state ---------------------------------------------------------

test("a pattern that is none cannot get into the rules of a state", () => {
  const rules = (project: string | null) =>
    stateRules.shape.registrationFormat.safeParse({ agent: null, project }).success;
  expect(rules("^CG/\\d{4}$")).toBe(true);
  expect(rules(null)).toBe(true);
  expect(rules("(")).toBe(false);
  expect(rules("x".repeat(201))).toBe(false);
  expect(stateRules.shape.landChecks.parse(undefined)).toBe("both");
  expect(stateRules.shape.registerLook.parse(undefined)).toBe(false);
});
