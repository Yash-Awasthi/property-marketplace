import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { factText, photoLabel, typeChoices } from "./text";

test("the name of a photo from a site visit is said in Hindi, and a typed one stays as it is", () => {
  // As visits.ts of the server writes it.
  expect(photoLabel("hi", "Staff visit, 26 Dec 2026")).toMatch(/^कर्मचारी की विज़िट, .*2026$/);
  expect(photoLabel("en", "Staff visit, 26 Dec 2026")).toBe("Staff visit, 26 Dec 2026");
  expect(photoLabel("hi", "Kitchen")).toBe("Kitchen");
});

test("a fact is shown with its unit, and a date as a date", () => {
  expect(factText("en", "readyBy", "2028-06-30")).toBe("30 Jun 2028");
  expect(factText("hi", "roadWidthFt", 30)).toBe("30 फुट");
  expect(factText("en", "electricity", true)).toBe("Yes");
});

test("every type of property the server knows can be chosen, in both languages", () => {
  const server = readFileSync(new URL("../../server/src/matching.ts", import.meta.url), "utf8");
  const known = [
    ...server
      .split("PROPERTY_TYPES = [")[1]!
      .split("]")[0]!
      .matchAll(/"(\w+)"/g),
  ].map(([, type]) => type!);
  expect(known).toContain("home");
  expect(
    typeChoices("en")
      .map(([type]) => type)
      .sort(),
  ).toEqual(known.sort());
  expect(typeChoices("en")).toContainEqual(["commercial_unit", "Shop or office"]);
  expect(typeChoices("hi")).toContainEqual(["project", "प्रोजेक्ट"]);
});
