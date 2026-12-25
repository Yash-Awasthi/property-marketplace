import { expect, test } from "vitest";
import { withEdits } from "./edits";

const stored = { price: "45,00,000", description: "Old words", land: null as string | null };

test("typed text stays while the value under it is the same", () => {
  const edits = { price: { from: "45,00,000", to: "50 lakh" }, land: { from: null, to: "no" } };
  expect(withEdits(stored, edits)).toEqual({ price: "50 lakh", description: "Old words", land: "no" });
  expect(withEdits({ ...stored, description: "New words" }, edits)).toMatchObject({
    price: "50 lakh",
    description: "New words",
  });
});

test("typed text gives way once its value was stored anew", () => {
  const edits = { price: { from: "45,00,000", to: "50 lakh" } };
  expect(withEdits({ ...stored, price: "50,00,000" }, edits).price).toBe("50,00,000");
});

test("an emptied field stays empty, and one that is no longer there adds nothing", () => {
  expect(withEdits(stored, { price: { from: "45,00,000", to: "" } }).price).toBe("");
  expect(withEdits(stored, { gone: { from: "a", to: "b" } })).toEqual(stored);
});
