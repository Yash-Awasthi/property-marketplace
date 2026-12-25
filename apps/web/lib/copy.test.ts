import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { COPY, projectTitle } from "./copy";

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

const source = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const SERVER = "apps/server/test";
const PAGES = "apps/web/e2e/public.spec.ts";

/** Each promise of the home page, with the tests that prove it. */
const PROMISES: [text: string, file: string, test: string][] = [
  ["description", `${SERVER}/offers/create.test.ts`, "a second seller of the same khasra joins the existing property"],
  ["description", `${SERVER}/properties.test.ts`, "the exact pin is shown only with the seller's yes"],
  ["hero.body", `${SERVER}/offers/create.test.ts`, "a second seller of the same khasra joins the existing property"],
  ["sellers.body", `${SERVER}/offers/create.test.ts`, "a second seller of the same khasra joins the existing property"],
  ["sellers.note", `${SERVER}/conversations/chats.test.ts`, "other people cannot read, write or list a chat"],
  ["sellers.rows.0.proof", `${SERVER}/offers/publishing.test.ts`, "each role needs its own papers"],
  [
    "sellers.rows.1.proof",
    `${SERVER}/offers/authority.test.ts`,
    "a broker needs a registration and an owner's consent, and the owner can withdraw it",
  ],
  ["checks.body", PAGES, "a badge opens to show its date and what it does not prove"],
  ["checks.rows.0.looks", `${SERVER}/staff/decisions.test.ts`, "a revoked identity takes both live offers out of view"],
  ["checks.rows.1.looks", `${SERVER}/offers/publishing.test.ts`, "each role needs its own papers"],
  [
    "checks.rows.2.looks",
    `${SERVER}/offers/create.test.ts`,
    "a pin far from its place is refused, and one a little outside goes to review",
  ],
  [
    "checks.rows.2.looks",
    `${SERVER}/offers/create.test.ts`,
    "the place decides about its PIN codes and district, and the state about the boundary",
  ],
  [
    "checks.rows.3.looks",
    `${SERVER}/offers/authority.test.ts`,
    "a project paper needs a registration number in the format of the state",
  ],
  [
    "checks.rows.4.looks",
    `${SERVER}/clock/jobs.test.ts`,
    "an offer is paused only 48 hours after a saved question, ended later, and returns when confirmed",
  ],
  [
    "safety.body",
    `${SERVER}/conversations/calls.test.ts`,
    "calls need permission, proof of who calls and a waking hour",
  ],
  ["safety.body", `${SERVER}/conversations/chats.test.ts`, "the other person's number is never in a reply"],
  [
    "safety.body",
    `${SERVER}/conversations/chats.test.ts`,
    "live messages reach the other person, with a receipt and a warning",
  ],
  ["safety.body", `${SERVER}/words.test.ts`, "a number written in words only warns in a chat"],
  [
    "safety.report",
    `${SERVER}/trust/complaints.test.ts`,
    "only the two people in a chat can report its messages, and the report names the chat",
  ],
  [
    "land.facts.0.text",
    `${SERVER}/offers/create.test.ts`,
    "two parts of one khasra that overlap are asked about, and separate parts are not",
  ],
  [
    "land.facts.0.text",
    `${SERVER}/staff/matches.test.ts`,
    "a likely match asks first, then waits for a reviewer and can be merged and separated",
  ],
  [
    "land.facts.1.text",
    `${SERVER}/offers/authority.test.ts`,
    "checklist papers are reviewed, and buyers see only their state",
  ],
  ["land.facts.2.text", PAGES, "a farmland page says who may buy it before any contact"],
  [
    "land.facts.3.text",
    `${SERVER}/offers/authority.test.ts`,
    "checklist papers are reviewed, and buyers see only their state",
  ],
  ["list.body", `${SERVER}/offers/publishing.test.ts`, "each role needs its own papers"],
  [
    "list.body",
    `${SERVER}/offers/create.test.ts`,
    "an offer needs the seller's yes to a public place, and the yes is kept with its text",
  ],
  ["list.body", `${SERVER}/offers/publishing.test.ts`, "one unedited photo is needed"],
  ["list.body", `${SERVER}/commerce.test.ts`, "while the service is free no payment can be started"],
  ["listPage.body", "apps/web/lib/copy.test.ts", "promises to keep only what the listing form keeps"],
];

it("names a test that exists for every promise of the home page", () => {
  const texts = new Set(en.map(([path]) => path.slice(1)));
  expect(PROMISES.filter(([text]) => !texts.has(text))).toEqual([]);
  expect(PROMISES.filter(([, file, test]) => !source(file).includes(`"${test}"`))).toEqual([]);
  const promised = new Set(PROMISES.map(([text]) => text));
  const rows = [...texts].filter((path) => /^(checks\.rows\.\d+\.looks|land\.facts\.\d+\.text)$/.test(path));
  expect(rows.filter((path) => !promised.has(path))).toEqual([]);
});

it("names the same number of days as the server waits", () => {
  const days = /reconfirmDays: (\d+)/.exec(source("apps/server/src/settings.ts"))![1];
  expect(COPY.en.checks.rows[4]!.looks).toContain(`every ${days} days`);
});

it("promises to keep only what the listing form keeps", () => {
  const form = source("apps/web/app/[lang]/list/list-form.tsx");
  expect(form).toContain('const UNSTORED = ["unit", "khasra", "ulpin", "municipalNumber"];');
  expect(form).toMatch(/const stored = [^;]*at: null,[^;]*boundary: \[\],/);
});

it("calls a project by its name, or by its address when it has none", () => {
  expect(projectTitle({ projectName: "Green Court", typedAddress: "Sector 27" })).toBe("Green Court");
  expect(projectTitle({ projectName: null, typedAddress: "Sector 27" })).toBe("Sector 27");
});
