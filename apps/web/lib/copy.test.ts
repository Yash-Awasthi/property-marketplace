import { expect, it } from "vitest";
import { COPY } from "./copy";

const flatten = (value: unknown, path = ""): [string, string][] =>
  typeof value === "string"
    ? [[path, value]]
    : Object.entries(value as object).flatMap(([key, child]) => flatten(child, `${path}.${key}`));

const en = flatten(COPY.en);
const hi = flatten(COPY.hi);

it("has the same text in both languages, with none left empty", () => {
  expect(hi.map(([path]) => path)).toEqual(en.map(([path]) => path));
  expect([...en, ...hi].filter(([, text]) => !text.trim())).toEqual([]);
});

it("is translated, apart from prices and the language switch", () => {
  const same = hi.filter(([path, text]) => text === en.find(([other]) => other === path)?.[1]);
  expect(same.filter(([, text]) => !text.startsWith("₹"))).toEqual([]);
});
