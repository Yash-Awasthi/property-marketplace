import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { COPY } from "./copy";

const flatten = (value: unknown, path = ""): [string, string][] =>
  typeof value === "string"
    ? [[path, value]]
    : Object.entries(value as object).flatMap(([key, child]) => flatten(child, `${path}.${key}`));

const en = flatten(COPY.en);
const hi = flatten(COPY.hi);

interface Pair {
  where: string;
  en: string;
  hi: string;
}

const HINDI = /[\u0900-\u097F]/;
/** Texts kept beside each other in the code, as in t("Call", "…") or ["House", "…"]. */
function inCode(): Pair[] {
  const web = fileURLToPath(new URL("..", import.meta.url));
  const found: Pair[] = [];
  for (const folder of ["app", "components", "lib"]) {
    for (const file of readdirSync(`${web}/${folder}`, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file) || /\.test\.|^copy\.ts$/.test(file)) continue;
      const code = readFileSync(`${web}/${folder}/${file}`, "utf8");
      const texts = [...code.matchAll(/"(?:\\.|[^"\\\r\n])*"|`(?:\\.|[^`\\])*`/g)];
      for (const [index, first] of texts.entries()) {
        const second = texts[index + 1];
        if (!second || !/^\s*,\s*$/.test(code.slice(first.index + first[0].length, second.index))) continue;
        if (HINDI.test(first[0]) || !HINDI.test(second[0])) continue;
        found.push({ where: `${folder}/${file}`, en: first[0].slice(1, -1), hi: second[0].slice(1, -1) });
      }
    }
  }
  return found;
}

const code = inCode();
const pairs: Pair[] = [...en.map(([path, text], index) => ({ where: path, en: text, hi: hi[index]![1] })), ...code];

const SLOT = /\$\{[^{}]*\}/g;
const plain = (text: string) => text.replaceAll(SLOT, "");
const digits = (text: string) =>
  (
    plain(text)
      .replaceAll(/[\u0966-\u096F]/g, (digit) => String(digit.charCodeAt(0) - 0x966))
      .match(/\d+/g) ?? []
  )
    .sort()
    .join(" ");
/** The choice between "seller" and "sellers" is English only. */
const slots = (text: string) => (text.match(SLOT) ?? []).filter((slot) => !slot.includes("=== 1 ?")).sort();
const sentences = (text: string) => plain(text).match(/[\u0964.!?](\s|$)/g)?.length ?? 0;

/** Hindi says these two sentences as one, and nothing is left out. */
const JOINED = ["Scanning a QR code or entering a UPI PIN sends money. It never receives it."];

it("has the same text in both languages, with none left empty", () => {
  expect(hi.map(([path]) => path)).toEqual(en.map(([path]) => path));
  expect([...en, ...hi].filter(([, text]) => !text.trim())).toEqual([]);
  // Fewer means the search of the code has stopped finding them.
  expect(code.length).toBeGreaterThan(1300);
});

it("is translated, apart from prices and the language switch", () => {
  const same = hi.filter(([path, text]) => text === en.find(([other]) => other === path)?.[1]);
  expect(same.filter(([, text]) => !text.startsWith("₹"))).toEqual([]);
});

it("keeps the same numbers in every Hindi text", () => {
  expect(pairs.filter((pair) => digits(pair.en) !== digits(pair.hi))).toEqual([]);
});

it("has every Hindi text about as long as the English one", () => {
  const odd = pairs.filter((pair) => {
    const [from, to] = [plain(pair.en).length, plain(pair.hi).length];
    return (from >= 20 && to < from * 0.35) || to > from * 1.8 + 12;
  });
  expect(odd).toEqual([]);
});

it("leaves no part out of any Hindi text", () => {
  expect(pairs.filter((pair) => slots(pair.en).join() !== slots(pair.hi).join())).toEqual([]);
  expect(pairs.filter((pair) => sentences(pair.hi) < sentences(pair.en) && !JOINED.includes(pair.en))).toEqual([]);
});
