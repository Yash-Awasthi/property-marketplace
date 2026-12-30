import { afterEach, expect, test, vi } from "vitest";
import { type Find, understand } from "../../src/modules/search/words.ts";

const none: Find = async () => [];

test.each([
  ["2 bhk near ambuja mall under 50 lakh", "ambuja mall", ""],
  ["flat near city centre in corner", "city centre", "corner"],
  ["ambuja mall के पास फ्लैट", "ambuja mall", ""],
  ["ambuja mall ke paas makan", "ambuja mall", ""],
])("the unknown name in %s", async (text, name, words) => {
  expect((await understand(text, none)).unknown).toEqual({ name, words });
});

test.each(["flat near me", "ambuja mall", "flat near"])("nothing to look up in %s", async (text) => {
  expect((await understand(text, none)).unknown).toBeUndefined();
});

const CITY = { name: "Raipur", latitude: 21.25, longitude: 81.63 };
const place = (lat: number, lng: number, more = {}) => ({
  types: ["shopping_mall"],
  geometry: { location: { lat, lng } },
  ...more,
});

async function finder(answer: unknown) {
  vi.resetModules();
  vi.stubEnv("MAP_SUPPLIER", "google");
  vi.stubEnv("MAP_SERVER_KEY", "server-key");
  vi.stubEnv("PLACE_FINDER", "google");
  const asked = vi.fn(async (_url: string) => Response.json(answer));
  vi.stubGlobal("fetch", asked);
  const { placeFinder } = await import("../../src/place-finder.ts");
  return { asked, find: () => placeFinder.get()!.find({ name: "ambuja mall", city: CITY }, AbortSignal.timeout(1000)) };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

test("the supplier hears the name and the city alone", async () => {
  const { asked, find } = await finder({ status: "OK", results: [place(21.27, 81.68)] });
  expect(await find()).toEqual({ at: { latitude: 21.27, longitude: 81.68 } });
  const { searchParams } = new URL(asked.mock.calls[0]![0]);
  expect(searchParams.get("address")).toBe("ambuja mall, Raipur");
  expect([...searchParams.keys()].sort()).toEqual(["address", "bounds", "components", "key"]);
});

test.each([
  { status: "ZERO_RESULTS", results: [] },
  { status: "OK", results: [place(21.2, 81.6, { partial_match: true })] },
  { status: "OK", results: [place(21.2, 81.6, { types: ["locality", "political"] })] },
])("a guess is not taken", async (answer) => {
  expect(await (await finder(answer)).find()).toEqual({ at: null });
});

test("a refusal is a fault", async () => {
  await expect((await finder({ status: "OVER_QUERY_LIMIT", results: [] })).find()).rejects.toThrow();
});

test("it does not start beside the map of another supplier", async () => {
  vi.resetModules();
  vi.stubEnv("PLACE_FINDER", "google");
  vi.stubEnv("MAP_SUPPLIER", "mappls");
  await expect(import("../../src/place-finder.ts")).rejects.toThrow("MAP_SUPPLIER=google");
});
