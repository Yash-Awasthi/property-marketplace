import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chosen, confirmedOn, drop } from "./compare";

const api = vi.hoisted(() => ({ api: vi.fn(async () => ({})), looksSignedIn: vi.fn(() => false) }));
vi.mock("./api", () => api);

const kept = new Map<string, string>();

beforeEach(() => {
  kept.clear();
  api.api.mockClear();
  api.looksSignedIn.mockReturnValue(false);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("removes one from the list of this device", async () => {
  kept.set("compare", '["a","b"]');
  await drop("a");
  expect(chosen()).toEqual(["b"]);
  expect(api.api).not.toHaveBeenCalled();
});

it("removes one from the list of the account", async () => {
  api.looksSignedIn.mockReturnValue(true);
  await drop("a", ["a", "b"]);
  expect(api.api).toHaveBeenCalledWith("/me/comparison", { method: "PUT", body: { properties: ["b"] } });
});

it("leaves the own list alone when a shared one is cut", async () => {
  api.looksSignedIn.mockReturnValue(true);
  kept.set("compare", '["mine"]');
  await drop("theirs");
  expect(chosen()).toEqual(["mine"]);
  expect(api.api).not.toHaveBeenCalled();
});

it("gives no date for a property without an offer", () => {
  expect(confirmedOn({ page: "closed", confirmed: "2026-01-01" })).toBeNull();
  expect(confirmedOn({ confirmed: null as unknown as string })).toBeNull();
  expect(confirmedOn({ page: "public", confirmed: "2026-01-01" })).toBe("2026-01-01");
});
