import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { FACTS, factsOf, NUMBERS, YES_NO } from "./listing-facts";

const server = readFileSync(new URL("../../server/src/matching.ts", import.meta.url), "utf8");

it("sends the facts of a shop as the server reads them", () => {
  const typed = { carpetSqft: "1200", powerKw: "7.5", lifts: "2", fireApproval: "true", fitOut: "fitted", floor: " " };
  expect(factsOf("commercial_unit", typed)).toEqual({
    carpetSqft: 1200,
    powerKw: 7.5,
    lifts: 2,
    fireApproval: true,
    fitOut: "fitted",
  });
});

it("knows which facts are numbers and which are yes or no", () => {
  for (const key of new Set(Object.values(FACTS).flat())) {
    const kind = new RegExp(`^  ${key}: (z\\.\\w+|sqftGiven)`, "m").exec(server)?.[1] ?? "not known to the server";
    expect(NUMBERS.includes(key), `${key}: ${kind}`).toBe(["z.number", "z.int", "sqftGiven"].includes(kind));
    expect(YES_NO.includes(key), `${key}: ${kind}`).toBe(kind === "z.boolean");
  }
});
