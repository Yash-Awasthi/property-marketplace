import { beforeEach, expect, it, vi } from "vitest";
import { forgetNotes, noteOf, priceChanges, writeNote } from "./saved-notes";

const DAY = 86_400_000;
const home = (saleLow: number | null, rentLow: number | null = null) => [{ id: "a", saleLow, rentLow }];

beforeEach(() => {
  const kept: Record<string, string> = {};
  // Object.keys of a real localStorage gives the names, so the methods are not enumerable here either.
  const methods = {
    getItem: (key: string) => kept[key] ?? null,
    setItem: (key: string, value: string) => {
      kept[key] = value;
    },
    removeItem: (key: string) => {
      delete kept[key];
    },
  };
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(kept, name, { value, enumerable: false });
  vi.stubGlobal("localStorage", kept);
});

it("tells of a price that changed since the last look, for a day", () => {
  expect(priceChanges(home(500), 0)).toEqual({});
  expect(priceChanges(home(500), 10 * DAY)).toEqual({});
  expect(priceChanges(home(400), 20 * DAY)).toEqual({ a: { paise: -100, since: new Date(0).toISOString() } });
  expect(priceChanges(home(400), 20.5 * DAY)).toEqual({ a: { paise: -100, since: new Date(0).toISOString() } });
  expect(priceChanges(home(400), 21 * DAY)).toEqual({});
});

it("compares rent where there is no sale, and skips what has no price", () => {
  priceChanges(home(null, 20), 0);
  expect(priceChanges(home(null, 30), DAY)).toMatchObject({ a: { paise: 10 } });
  expect(priceChanges(home(null), 2 * DAY)).toEqual({});
});

it("starts again when the stored prices are broken", () => {
  localStorage.setItem("mine:saved-prices", "{");
  expect(priceChanges(home(500))).toEqual({});
  localStorage.setItem("mine:saved-prices", "null");
  expect(priceChanges(home(500))).toEqual({});
});

it("keeps a note until it is emptied or the account signs out", () => {
  writeNote("a", "Ask about water");
  writeNote("b", "Near school");
  expect(noteOf("a")).toBe("Ask about water");
  writeNote("a", "  ");
  expect(noteOf("a")).toBe("");
  forgetNotes();
  expect(noteOf("b")).toBe("");
});
