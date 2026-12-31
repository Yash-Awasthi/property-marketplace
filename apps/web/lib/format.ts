import { pick } from "./pick";
import { type Language, LOCALE } from "./site";

const ZONE = "Asia/Kolkata";

/** ₹45 lakh and ₹1.25 crore, the way prices are spoken. Exact when it would otherwise hide something. */
export function money(paise: number, lang: Language, exact = false): string {
  const rupees = paise / 100;
  const full = () =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    }).format(rupees);
  if (exact || rupees < 100_000) return full();
  const crore = rupees >= 10_000_000;
  const amount = rupees / (crore ? 10_000_000 : 100_000);
  const rounded = Math.round(amount * 100) / 100;
  if (rounded !== amount) return full();
  const unit = lang === "hi" ? (crore ? "करोड़" : "लाख") : crore ? "crore" : "lakh";
  return `₹${rounded.toLocaleString("en-IN")} ${unit}`;
}

/** `rent`: for a month, or for a bed and a month. */
export function priceRange(low: number, high: number, lang: Language, rent: boolean | "bed" = false): string {
  const each = rent === "bed" ? [" a bed", " प्रति बेड"] : rent ? [" a month", " प्रति माह"] : ["", ""];
  const month = each[lang === "hi" ? 1 : 0];
  const dash = lang === "hi" ? " से " : " to ";
  return `${low === high ? money(low, lang) : `${money(low, lang)}${dash}${money(high, lang)}`}${month}`;
}

/** Square feet for buildings; farmland also in acres. */
export function area(sqft: number, lang: Language, land = false): string {
  const number = (value: number) => value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  if (land && sqft >= 21_780)
    return `${number(Math.round((sqft / 43_560) * 100) / 100)} ${lang === "hi" ? "एकड़" : "acre"}`;
  return `${number(Math.round(sqft))} ${lang === "hi" ? "वर्ग फुट" : "sq ft"}`;
}

/** The size of one property as every page says it. */
export const sizeOf = (property: { type: string; areaSqft: number }, lang: Language) =>
  area(property.areaSqft, lang, property.type === "farmland");

/** What is asked for one property. A project has only the price it starts at, and a PG that of its cheapest bed. */
export const askedPrice = (type: string, low: number, high: number, lang: Language, rent = false) =>
  type === "project"
    ? lang === "hi"
      ? `${money(low, lang)} से शुरू`
      : `From ${money(low, lang)}`
    : priceRange(low, high, lang, type === "pg" ? "bed" : rent);

const date = (value: string | Date, lang: Language, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(LOCALE[lang], { timeZone: ZONE, ...options }).format(new Date(value));

export const day = (value: string | Date, lang: Language) =>
  date(value, lang, { day: "numeric", month: "short", year: "numeric" });
export const month = (value: string | Date, lang: Language) => date(value, lang, { month: "long", year: "numeric" });
export const time = (value: string | Date, lang: Language) => date(value, lang, { hour: "numeric", minute: "2-digit" });
const year = (value: string | Date) => date(value, "en", { year: "numeric" });
/** With the year when it is not this one. */
export const dayTime = (value: string | Date, lang: Language) =>
  date(value, lang, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(year(value) !== year(new Date()) && { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });

/** What a date and time field shows for this moment. Such fields are in India time on every device. */
export const fieldTime = (value: Date) => new Date(value.getTime() + 330 * 60_000).toISOString().slice(0, 16);
/** The moment that was typed into such a field. */
export const typedTime = (text: string) => new Date(`${text}+05:30`).toISOString();

/** How many accounts opened a property. */
export const viewed = (count: number, lang: Language) =>
  pick(lang)(`${count} ${count === 1 ? "view" : "views"}`, `${count} ${count === 1 ? "व्यक्ति" : "लोगों"} ने देखा`);

export function distance(metres: number, lang: Language): string {
  if (metres < 950) return `${Math.round(metres / 10) * 10} ${lang === "hi" ? "मी." : "m"}`;
  return `${(metres / 1000).toLocaleString("en-IN", { maximumFractionDigits: 1 })} ${lang === "hi" ? "कि.मी." : "km"}`;
}

/** A wait, rounded up so that nobody comes back too early. */
export function duration(seconds: number, lang: Language): string {
  const [size, one, many, hindiOne, hindiMany] =
    seconds < 60
      ? ([1, "second", "seconds", "सेकंड", "सेकंड"] as const)
      : seconds < 3600
        ? ([60, "minute", "minutes", "मिनट", "मिनट"] as const)
        : ([3600, "hour", "hours", "घंटा", "घंटे"] as const);
  const count = Math.max(1, Math.ceil(seconds / size));
  const word = lang === "hi" ? (count === 1 ? hindiOne : hindiMany) : count === 1 ? one : many;
  return `${count} ${word}`;
}

/** Names that are written the same way in Hindi text. */
const SAME_IN_HINDI = new Set(["ULPIN", "RERA", "PIN", "SMS", "UPI", "GST", "Matterport", "Kuula", "YouTube"]);

/** The English words left in a text that should be Hindi. */
export const englishWords = (text: string): string[] =>
  (text.replace(/\S+@\S+|https?:\S+/g, "").match(/[A-Za-z]{2,}/g) ?? []).filter((word) => !SAME_IN_HINDI.has(word));

/** Digits typed on a Hindi keyboard, as the server reads them. */
export const latin = (text: string) => text.replace(/[\u0966-\u096f]/g, (digit) => String(digit.charCodeAt(0) - 0x966));

/** Turns "45,00,000", "45 lakh" and "1.2 cr" into paise. */
export function parseMoney(text: string): number | null {
  const plain = latin(text)
    // A Hindi letter with a dot can be typed as one sign or as two. This makes them two.
    .normalize("NFC")
    .replace(/[₹,\s]/g, "")
    .toLowerCase();
  const found =
    /^(\d+(?:\.\d+)?)(lakhs?|lacs?|l|\u0932\u093e\u0916|crores?|cr|\u0915\u0930\u094b\u0921\u093c?|k|\u0939\u091c\u093c?\u093e\u0930)?$/.exec(
      plain,
    );
  if (!found) return null;
  const unit = found[2] ?? "";
  const times = /^(cr|\u0915\u0930)/.test(unit) ? 1e7 : /^(l|\u0932)/.test(unit) ? 1e5 : unit ? 1e3 : 1;
  const paise = Math.round(Number(found[1]) * times * 100);
  return Number.isSafeInteger(paise) ? paise : null;
}
