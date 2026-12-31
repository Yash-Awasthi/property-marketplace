import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { choose, chosen, comparing, confirmedOn, drop, forgetChosen } from "./compare";

const api = vi.hoisted(() => ({
  api: vi.fn(async (_path: string, _how?: object): Promise<unknown> => ({})),
  looksSignedIn: vi.fn(() => false),
}));
vi.mock("./api", () => api);

const kept = new Map<string, string>();
/** The list of the account, and the properties that are still public. */
let account: string[] = [];
const items = (ids: string[]) => ({ items: ids.map((id) => ({ id })) });
const saves = () => api.api.mock.calls.filter(([, how]) => how);

beforeEach(() => {
  kept.clear();
  account = [];
  api.api.mockReset();
  api.api.mockImplementation(async (path, how) => {
    if (how) return {};
    return items(
      path.startsWith("/properties?ids=")
        ? path
            .slice(16)
            .split(",")
            .filter((id) => id !== "closed")
        : account,
    );
  });
  api.looksSignedIn.mockReturnValue(false);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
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
  account = ["mine"];
  await drop("theirs");
  expect(saves()).toEqual([]);
});

it("gives no date for a property without an offer", () => {
  expect(confirmedOn({ page: "closed", confirmed: "2026-01-01" })).toBeNull();
  expect(confirmedOn({ confirmed: null as unknown as string })).toBeNull();
  expect(confirmedOn({ page: "public", confirmed: "2026-01-01" })).toBe("2026-01-01");
});

it("adds to what the account holds, whatever this device knows", async () => {
  api.looksSignedIn.mockReturnValue(true);
  account = ["a", "b"];
  expect(await choose("c", true)).toEqual(["a", "b", "c"]);
  expect(saves()).toEqual([["/me/comparison", { method: "PUT", body: { properties: ["a", "b", "c"] } }]]);
  expect(await choose("a", false)).toEqual(["b"]);
});

it("takes along what was chosen before signing in, but nothing that closed", async () => {
  kept.set("compare", '["b","closed","c"]');
  api.looksSignedIn.mockReturnValue(true);
  account = ["a", "b"];
  expect(await comparing()).toEqual(["a", "b", "c"]);
  await choose("d", true);
  expect(saves()[0]![1]).toMatchObject({ body: { properties: ["a", "b", "c", "d"] } });
  // The account has it now, so the next person on this device does not get it.
  expect(chosen()).toEqual([]);
});

it("saves nothing for a fifth one or for one that is there already", async () => {
  api.looksSignedIn.mockReturnValue(true);
  account = ["a", "b", "c", "d"];
  expect(await choose("e", true)).toEqual(account);
  expect(await choose("a", true)).toEqual(account);
  expect(saves()).toEqual([]);
});

it("keeps the list on the device without an account, and forgets it when asked", async () => {
  expect(await choose("a", true)).toEqual(["a"]);
  expect(chosen()).toEqual(["a"]);
  expect(api.api).not.toHaveBeenCalled();
  forgetChosen();
  expect(chosen()).toEqual([]);
});

it("reads a damaged list of this device as an empty one, and never more than four", () => {
  for (const [text, ids] of [
    ["{", []],
    ['"abc"', []],
    ["null", []],
    ['[1, "a", null, "b"]', ["a", "b"]],
    ['["a","b","c","d","e"]', ["a", "b", "c", "d"]],
  ] as const) {
    kept.set("compare", text);
    expect(chosen(), text).toEqual(ids);
  }
});

it("goes on without a store, as in a private window", async () => {
  const closed = () => {
    throw new Error("no store");
  };
  vi.stubGlobal("localStorage", { getItem: closed, setItem: closed, removeItem: closed });
  expect(chosen()).toEqual([]);
  expect(await choose("a", true)).toEqual(["a"]);
  expect(forgetChosen).not.toThrow();
});

it("keeps the list of the account when the properties of this device cannot be read", async () => {
  api.looksSignedIn.mockReturnValue(true);
  account = ["a", "b"];
  kept.set("compare", '["c"]');
  api.api.mockImplementation(async (path) => {
    if (path.startsWith("/properties")) throw new Error("away");
    return items(account);
  });
  expect(await comparing()).toEqual(["a", "b"]);
});

it("joins both lists up to four", async () => {
  api.looksSignedIn.mockReturnValue(true);
  account = ["a", "b", "c"];
  kept.set("compare", '["c","d","e"]');
  api.api.mockImplementation(async (path) => items(path.startsWith("/properties") ? ["c", "d", "e"] : account));
  expect(await comparing()).toEqual(["a", "b", "c", "d"]);
});
