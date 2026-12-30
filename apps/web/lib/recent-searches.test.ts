import { beforeEach, expect, it, vi } from "vitest";
import { forgetSearches, rememberSearch, searches } from "./recent-searches";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.useRealTimers();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});

it("keeps the five newest, each name once", () => {
  for (const name of ["1", "2", "3", "4", "5", "6", "4"]) rememberSearch({ path: `/search?q=${name}`, name });
  expect(searches().map((item) => item.name)).toEqual(["4", "6", "5", "3", "2"]);
});

it("offers only paths of the search page, and none older than 30 days", () => {
  const now = Date.now();
  const item = (path: unknown, at = now) => ({ path, name: "x", at });
  kept.set(
    "searches",
    JSON.stringify([
      item("/search?intent=buy"),
      item("https://elsewhere.example/search?"),
      item("//elsewhere.example"),
      item(null),
      item("/search?old", now - 31 * 86_400_000),
      null,
    ]),
  );
  expect(searches().map(({ path }) => path)).toEqual(["/search?intent=buy"]);
});

it("survives broken storage and forgets", () => {
  kept.set("searches", "{");
  expect(searches()).toEqual([]);
  rememberSearch({ path: "/search?a", name: "a" });
  forgetSearches();
  expect(searches()).toEqual([]);
});
