import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

export const RATED = [
  ["water", "Water", "पानी"],
  ["power", "Power", "बिजली"],
  ["noise", "Noise", "शोर"],
  ["roads", "Roads", "सड़कें"],
  ["safety", "Safety", "सुरक्षा"],
  ["transport", "Transport", "आवागमन"],
] as const;

export type Rated = (typeof RATED)[number][0];

export type Ratings = Record<Rated, number | null>;

export interface Lived {
  lives: "now" | "before";
  fromYear: number | null;
  toYear: number | null;
  knownBy: string;
}

export function livedText(lang: Language, { lives, fromYear, toYear }: Lived) {
  const t = pick(lang);
  if (lives === "now") {
    return fromYear ? t(`Lives here since ${fromYear}`, `${fromYear} से यहाँ रहते हैं`) : t("Lives here", "यहाँ रहते हैं");
  }
  if (fromYear && toYear) return t(`Lived here ${fromYear} to ${toYear}`, `${fromYear} से ${toYear} तक यहाँ रहे`);
  if (fromYear) return t(`Lived here from ${fromYear}`, `${fromYear} से यहाँ रहे थे`);
  return toYear ? t(`Lived here until ${toYear}`, `${toYear} तक यहाँ रहे`) : t("Lived here before", "पहले यहाँ रहते थे");
}

export function knownText(lang: Language, knownBy: string) {
  const t = pick(lang);
  return knownBy === "listing"
    ? t("How we know: had a checked offer in this place", "हमें कैसे पता: इस जगह में उनका जाँचा हुआ प्रस्ताव रहा है")
    : t("How we know: their own word, not checked", "हमें कैसे पता: उनका अपना कहना, जाँचा नहीं गया");
}

export const ratingsText = (lang: Language, ratings: Ratings) =>
  RATED.flatMap(([key, en, hi]) => {
    const value = ratings[key];
    const t = pick(lang);
    const name = t(en, hi);
    return value ? [t(`${name} ${value} of 5`, `${name} 5 में से ${value}`)] : [];
  }).join(", ");
