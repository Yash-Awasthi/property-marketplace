import { EtagMismatch, type RangeResponse, type Source } from "pmtiles";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KeptSource, tilesAt } from "./map-files";

const bytes = (value: number) => new Uint8Array([value]).buffer;
const first = (answer: RangeResponse) => new Uint8Array(answer.data)[0];
let asked = 0;
let answer: () => Promise<RangeResponse>;
const from: Source = {
  getKey: () => "https://site.example/map/india.pmtiles",
  getBytes: async () => {
    asked++;
    return answer();
  },
};

/** As much of Cache Storage as the map uses. */
const stores = new Map<string, Map<string, Response>>();
const storage = {
  open: async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (key: string) => store.get(key)?.clone(),
      put: async (key: string, value: Response) => void store.set(key, value),
      keys: async () => [...store.keys()],
      delete: async (key: string) => store.delete(key),
    };
  },
  delete: async (name: string) => stores.delete(name),
};

beforeEach(() => {
  asked = 0;
  answer = async () => ({ data: bytes(asked), etag: '"may"' });
  stores.clear();
  vi.stubGlobal("caches", storage);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
/** Keeping goes on after the answer is given. */
const kept = () => vi.advanceTimersByTimeAsync(1);

it("reads a piece again without the line, also in the next visit", async () => {
  await new KeptSource("", from).getBytes(100, 8, undefined, '"may"');
  await kept();
  const again = await new KeptSource("", from).getBytes(100, 8, undefined, '"may"');
  expect([asked, first(again), again.etag]).toEqual([1, 1, '"may"']);
});

it("asks for the first bytes again after a day, because they name the map of the month", async () => {
  const source = new KeptSource("", from);
  await source.getBytes(0, 16);
  await kept();
  await source.getBytes(0, 16);
  expect(asked).toBe(1);
  vi.setSystemTime(Date.now() + 86_400_001);
  await source.getBytes(0, 16);
  expect(asked).toBe(2);
});

it("forgets the old map when the file is another one", async () => {
  const source = new KeptSource("", from);
  await source.getBytes(0, 16);
  await kept();
  answer = () => Promise.reject(new EtagMismatch("another file"));
  await expect(source.getBytes(100, 8, undefined, '"may"')).rejects.toThrow("another file");
  answer = async () => ({ data: bytes(9), etag: '"june"' });
  expect((await source.getBytes(0, 16)).etag).toBe('"june"');
});

it("asks once for a piece that two want together, and gives each a copy of its own", async () => {
  const source = new KeptSource("", from);
  const [one, two] = await Promise.all([source.getBytes(5, 1), source.getBytes(5, 1, new AbortController().signal)]);
  expect(asked).toBe(1);
  expect(two.data).not.toBe(one.data);
  expect(first(two)).toBe(first(one));
});

it("works in a browser that keeps nothing", async () => {
  vi.stubGlobal("caches", undefined);
  const source = new KeptSource("", from);
  await source.getBytes(5, 1);
  expect(first(await source.getBytes(5, 1))).toBe(2);
});

it("names the ground that a map shows when it opens", () => {
  const raipur = { center: [81.6296, 21.2514] as [number, number], zoom: 14 };
  // The usual count of tiles at depth 13.
  const column = Math.floor(((81.6296 + 180) / 360) * 2 ** 13);
  const turn = (21.2514 * Math.PI) / 180;
  const row = Math.floor(((1 - Math.log(Math.tan(turn) + 1 / Math.cos(turn)) / Math.PI) / 2) * 2 ** 13);
  expect(tilesAt({ ...raipur, width: 1, height: 1 }, 15)).toEqual([[13, column, row]]);
  expect(tilesAt({ ...raipur, width: 512, height: 1 }, 15)).toHaveLength(2);
  // Deeper than the file goes, the last depth is drawn larger.
  const close = tilesAt({ ...raipur, zoom: 18, width: 360, height: 400 }, 15);
  expect(new Set(close.map(([depth]) => depth))).toEqual(new Set([15]));
  expect(close.length).toBeLessThanOrEqual(4);
});
