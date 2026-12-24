import { plain } from "./names.ts";

const CONTACT =
  /(?:\+?91[\s-]*)?(?<!\d)[6-9](?:[\s.-]*\d){9}(?!\d)|[\w.+-]+@[\w-]+\.\w{2,}|https?:\/\/|www\.|\bwa\.me\b|\bt\.me\b|whats\s*app|व्हाट्सए?ऐ?प/i;

const GROUPS =
  "hindus?|muslims?|christians?|sikhs?|jains?|brahmins?|dalits?|harijans?|sc\\s*\\/\\s*st|biharis?|north\\s*indians?|south\\s*indians?|हिंदू|हिन्दू|मुस्लिम|मुसलमान|ईसाई|सिख|जैन|ब्राह्मण|दलित|बिहारी";
const PREFERENCE = new RegExp(
  `(?:only|prefer(?:red|ably)?|no|not\\s+for|except|strictly|सिर्फ|केवल|नहीं)\\s+(?:for\\s+|to\\s+)?(?:${GROUPS})|(?:${GROUPS})\\s+(?:only|preferred|not\\s+allowed|please|family\\s+only|families\\s+only|परिवार|ही|नहीं|को\\s+नहीं)`,
  "i",
);

export type TextProblem = "contact_details" | "group_preference";

/** What must be fixed or reviewed before a listing's text is public. */
export function textProblems(text: string): TextProblem[] {
  const value = plain(text);
  const found: TextProblem[] = [];
  if (CONTACT.test(value)) found.push("contact_details");
  if (PREFERENCE.test(value)) found.push("group_preference");
  return found;
}

export type Warning = "fee_before_visit" | "one_time_code" | "qr_payment" | "leaving_site";

const WARNINGS: [Warning, RegExp][] = [
  [
    "fee_before_visit",
    /gate\s*pass|visiting?\s*(?:fee|charge|card)|token\s*(?:money|amount|advance)|advance\s*(?:payment|money|pay)|registration\s*(?:fee|charge)s?\s*(?:first|before)|गेट\s*पास|टोकन|एडवांस|अग्रिम/i,
  ],
  ["one_time_code", /\botp\b|one[\s-]*time\s*(?:code|password)|verification\s*code|ओटीपी|ओ\.टी\.पी/i],
  ["qr_payment", /\bqr\b|scan\s*(?:the|this|my)?\s*code|\bupi\b|google\s*pay|g\s*pay|phone\s*pe|paytm|क्यूआर|यूपीआई/i],
  ["leaving_site", CONTACT],
];

/** The most serious known fraud sign in a chat message, or null. */
export const warningFor = (text: string): Warning | null =>
  WARNINGS.find(([, pattern]) => pattern.test(plain(text)))?.[0] ?? null;
