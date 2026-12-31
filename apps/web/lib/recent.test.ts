import { beforeEach, expect, it, vi } from "vitest";
import { forgetRecent, recent, remember } from "./recent";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
});
const see = (id: string) => remember({ id, path: `/property/${id}`, name: id });

it("keeps the last twelve, each once, newest first", () => {
  for (let i = 0; i < 15; i++) see(`p${i}`);
  see("p10");
  const ids = recent().map((item) => item.id);
  expect(ids).toHaveLength(12);
  expect(ids.slice(0, 2)).toEqual(["p10", "p14"]);
  expect(new Set(ids).size).toBe(12);
});

it("drops what is old, damaged or forgotten", () => {
  store.set("recent", JSON.stringify([{ id: "old", path: "/", name: "old", at: Date.now() - 31 * 86_400_000 }]));
  expect(recent()).toEqual([]);
  store.set("recent", "{");
  expect(recent()).toEqual([]);
  see("a");
  forgetRecent();
  expect(recent()).toEqual([]);
});

it("reads what is no list as nothing, and keeps a page for just under 30 days", () => {
  for (const text of ["{", "5", '{"id":"a"}', "null"]) {
    store.set("recent", text);
    expect(recent(), text).toEqual([]);
  }
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  try {
    const at = (days: number, more = 0) => 1_800_000_000_000 - days * 86_400_000 + more;
    store.set(
      "recent",
      JSON.stringify([{ id: "young", at: at(30, 1) }, { id: "old", at: at(30) }, null, { id: 5, at: at(0) }, "text"]),
    );
    expect(recent().map((item) => item.id)).toEqual(["young"]);
  } finally {
    vi.useRealTimers();
  }
});
