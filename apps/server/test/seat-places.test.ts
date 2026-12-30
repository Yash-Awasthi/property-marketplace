import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { readPlaces } from "../src/place-file.ts";

test("the stand-in places of Chhattisgarh are a file that the import takes, each inside a known district", async () => {
  const text = await readFile(new URL("../places/chhattisgarh-seats.csv", import.meta.url), "utf8");
  const rows = readPlaces("locality", text);
  expect(new Set(rows.map((row) => row.code)).size).toBe(rows.length);
  const started = [
    "durg",
    "bilaspur",
    "korba",
    "raigarh",
    "rajnandgaon",
    "dhamtari",
    "mahasamund",
    "bastar",
    "surguja",
  ];
  const known = new Set([
    "provisional-cg",
    ...["raipur", ...started].map((name) => `provisional-cg-district-${name}`),
    ...rows.filter((row) => row.kind === "district").map((row) => row.code),
  ]);
  expect(rows.filter((row) => !known.has(row.parent ?? ""))).toEqual([]);
  expect(rows.every((row) => row.latitude > 17.7 && row.latitude < 24.2 && row.longitude > 80.2)).toBe(true);
});
