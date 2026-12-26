import { expect, test } from "vitest";
import { homeName } from "./paths";

test("a flat without a bedroom is a studio, and one whose bedrooms are not known is not", () => {
  const flat = { type: "flat", areaSqft: 400 };
  expect(homeName("en", { ...flat, bedrooms: 0 }, "Shankar Nagar")).toBe("Studio flat in Shankar Nagar");
  expect(homeName("en", { ...flat, bedrooms: null }, "Shankar Nagar")).toBe("Flat in Shankar Nagar");
  expect(homeName("en", { ...flat, bedrooms: 2 }, "Shankar Nagar")).toBe("2 BHK flat in Shankar Nagar");
});
