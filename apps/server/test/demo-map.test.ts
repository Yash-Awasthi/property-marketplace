import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { demoMap } from "../src/demo-map.ts";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "demo-map-"));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
  vi.restoreAllMocks();
});
const own = { MAP_SUPPLIER: "own", MAP_KEY: "/offline-map" };

test("Chhattisgarh is fetched when there is no map", () => {
  const get = vi.fn((_name: string) => true);
  expect(demoMap(folder, get, {})).toEqual(own);
  expect(get.mock.calls).toEqual([["chhattisgarh"]]);
});

test("India comes first when it is there, but not while it is half loaded", () => {
  const get = vi.fn((_name: string) => true);
  writeFileSync(join(folder, "india.pmtiles.part"), "");
  demoMap(folder, get, {});
  writeFileSync(join(folder, "india.pmtiles"), "");
  expect(demoMap(folder, get, {})).toEqual(own);
  expect(get.mock.calls).toEqual([["chhattisgarh"], ["india"]]);
});

test("without a connection the demonstration still opens, and says why there is no map", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(demoMap(folder, () => false, { MAP_SUPPLIER: "own" })).toEqual({ MAP_SUPPLIER: "", MAP_KEY: "" });
  expect(warn).toHaveBeenCalledOnce();
});

test("a supplier with a key is left alone", () => {
  const get = vi.fn((_name: string) => true);
  expect(demoMap(folder, get, { MAP_SUPPLIER: "mappls", MAP_KEY: "k" })).toEqual({});
  expect(get).not.toHaveBeenCalled();
});
