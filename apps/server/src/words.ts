import { plain } from "./names.ts";
import { switches } from "./settings.ts";
import * as lists from "./word-lists.ts";

/** One spelling for letters that Hindi writes in more than one way. */
const fold = (text: string) =>
  plain(text)
    .toLowerCase()
    .replace(/[\u093c\u200b-\u200d]/g, "")
    .replace(/\u0901/g, "\u0902");

const words = (list: string[]) => `(?<![\\p{L}\\p{M}\\p{N}])(?:${fold(list.join("|"))})(?![\\p{L}\\p{M}\\p{N}])`;

const LINK =
  /[\w.+-]+@[\w-]+\.\w{2,}|[\w.+-]+\s*(?:@|\(at\)|\[at\]|\bat\b)\s*(?:gmail|yahoo|hotmail|outlook|rediffmail)\b|https?:\/\/|www\.|\bwa\.me\b|\bt\.me\b|whats\s*app|व्हाट्सए?ऐ?प/i;

const NUMBER_WORDS = [
  "zero|oh|shunya|sifar|शून्य|जीरो",
  "one|ek|एक",
  "two|do|दो",
  "three|teen|तीन",
  "four|cha+r|चार",
  "five|pa+nch|पांच",
  "six|chh?e|chhah|छह|छः|छे",
  "seven|sa+t|सात",
  "eight|aa?th?|आठ",
  "nine|nau|नौ",
].map((list) => new RegExp(words([list]), "gu"));
const REPEATED = new RegExp(`${words(["double|triple|डबल|ट्रिपल"])}[\\s-]*(\\d)`, "gu");
/** Digit groups with only signs between them. */
const CHAIN = /\d+(?:[ \t.\-_*()[\]{}/\\|:;'"+=~#•·–—,]{1,4}\d+)*/g;
const MOBILE = /^(?:91|0)?[6-9]\d{9}$/;

/** A mobile number written in digits or words, whole or in pieces. */
function hasPhone(value: string): boolean {
  let text = value;
  NUMBER_WORDS.forEach((pattern, digit) => {
    text = text.replace(pattern, String(digit));
  });
  text = text
    .replace(REPEATED, (all, digit: string) => digit.repeat(/^(?:triple|ट्रिपल)/.test(all) ? 3 : 2))
    // A price such as 75,00,00,000 and a list such as "81.62961, 21.25141" are not one number.
    .replace(/\d{1,2}(?:,\d\d)+,\d{3}|,\s/g, "\n");
  return (text.match(CHAIN) ?? []).some((chain) => {
    const groups = chain.match(/\d+/g)!;
    return groups.some((_, start) => {
      let joined = "";
      for (let end = start; end < groups.length && joined.length < 12; end++) {
        joined += groups[end];
        if (MOBILE.test(joined)) return true;
      }
      return false;
    });
  });
}

const hasContact = (value: string) => LINK.test(value) || hasPhone(value);

const CONDITION = new RegExp(words(lists.CONDITIONS), "u");
/** A group word, up to two more words, then a kind of place. */
const PLACE_NAME = new RegExp(
  `${words([...lists.CASTE, ...lists.RELIGION, ...lists.REGION, ...lists.FOOD])}` +
    `(?: (?!(?:only|no|not|near|famil|tenant|buyer|people|log|pariv|परिवार|लोग))[\\p{L}\\p{M}]+){0,2}? ${words(lists.PLACES)}`,
  "gu",
);

/** "Rajput family only" names a caste, not a condition about marriage. */
const GROUP_FAMILY = new RegExp(
  `${words([...lists.CASTE, ...lists.RELIGION, ...lists.REGION, ...lists.FOOD])} (?:famil(?:y|ies)|परिवार|फैमिली)`,
  "gu",
);

const group = (
  code: "caste" | "religion" | "region" | "food" | "marital",
  on: "wordsCaste" | "wordsReligion" | "wordsRegion" | "wordsFood" | "wordsMarital",
  list: string[],
  phrases?: string[],
) => ({
  code: `${code}_preference` as const,
  on,
  word: new RegExp(words(list), "u"),
  phrase: phrases && new RegExp(words(phrases), "u"),
});

const GROUPS = [
  group("caste", "wordsCaste", lists.CASTE),
  group("religion", "wordsReligion", lists.RELIGION),
  group("region", "wordsRegion", lists.REGION),
  group("food", "wordsFood", lists.FOOD),
  group("marital", "wordsMarital", lists.MARITAL, lists.MARITAL_PHRASES),
];

const PROMISE = new RegExp(words(lists.TITLE_PROMISES), "u");

export type TextProblem = "contact_details" | "title_promise" | "group_preference" | (typeof GROUPS)[number]["code"];

/** What must be fixed or reviewed before a text is public. The most exact reason comes first. */
export function textProblems(text: string): TextProblem[] {
  const value = fold(text);
  const parts = value
    .replace(/[-_]+/g, " ")
    .replace(/[^\S\n]+/g, " ")
    .split(/[.!?।,;\n]+/)
    .map((part) => part.replace(PLACE_NAME, " | "));
  const found: TextProblem[] = hasContact(value) ? ["contact_details"] : [];
  for (const { code, on, word, phrase } of GROUPS) {
    if (!switches[on]) continue;
    const named = (part: string) => word.test(part) && CONDITION.test(part);
    const said = (part: string) => phrase?.test(part.replace(GROUP_FAMILY, "| "));
    if (parts.some((part) => named(part) || said(part))) {
      found.push(code);
    }
  }
  if (parts.some((part) => PROMISE.test(part))) found.push("title_promise");
  // The older, wider code for the three that it named.
  if (found.some((code) => /^(caste|religion|region)_/.test(code))) found.push("group_preference");
  return found;
}

/** A word of a group anywhere outside the name of a place, with or without a condition. */
export function namesGroup(text: string): boolean {
  const value = fold(text)
    .replace(/[-_]+/g, " ")
    .replace(/[^\S\n]+/g, " ")
    .replace(PLACE_NAME, " | ");
  return GROUPS.some(({ on, word }) => switches[on] && word.test(value));
}

/** The same check for several public texts at once, such as a name, a label and a reply. */
export const publicTextProblems = <Name extends string>(texts: Record<Name, string | null | undefined>) =>
  Object.fromEntries(
    Object.entries(texts).map(([name, text]) => [name, textProblems((text as string | null | undefined) ?? "")]),
  ) as Record<Name, TextProblem[]>;

export type Warning = "fee_before_visit" | "one_time_code" | "qr_payment" | "leaving_site";

const matches = (pattern: RegExp) => (value: string) => pattern.test(value);

const WARNINGS: [Warning, (value: string) => boolean][] = [
  [
    "fee_before_visit",
    matches(
      /gate\s*pass|visiting?\s*(?:fee|charge|card)|token\s*(?:money|amount|advance)|advance\s*(?:payment|money|pay)|registration\s*(?:fee|charge)s?\s*(?:first|before)|गेट\s*पास|टोकन|एडवांस|अग्रिम/i,
    ),
  ],
  ["one_time_code", matches(/\botp\b|one[\s-]*time\s*(?:code|password)|verification\s*code|ओटीपी|ओ\.टी\.पी/i)],
  [
    "qr_payment",
    matches(/\bqr\b|scan\s*(?:the|this|my)?\s*code|\bupi\b|google\s*pay|g\s*pay|phone\s*pe|paytm|क्यूआर|यूपीआई/i),
  ],
  // A number in a chat is only warned about, never held back.
  ["leaving_site", (value) => hasContact(value.toLowerCase())],
];

/** The most serious known fraud sign in a chat message, or null. */
export const warningFor = (text: string): Warning | null => {
  const value = plain(text);
  return WARNINGS.find(([, found]) => found(value))?.[0] ?? null;
};
