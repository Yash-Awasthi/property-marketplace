import { expect, test } from "vitest";
import { photoLabel } from "./text";

test("the name of a photo from a site visit is said in Hindi, and a typed one stays as it is", () => {
  // As visits.ts of the server writes it.
  expect(photoLabel("hi", "Staff visit, 26 Dec 2026")).toMatch(/^कर्मचारी की विज़िट, .*2026$/);
  expect(photoLabel("en", "Staff visit, 26 Dec 2026")).toBe("Staff visit, 26 Dec 2026");
  expect(photoLabel("hi", "Kitchen")).toBe("Kitchen");
});
