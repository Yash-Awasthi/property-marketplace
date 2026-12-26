import { expect, test } from "vitest";
import { factText, photoLabel } from "./text";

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
