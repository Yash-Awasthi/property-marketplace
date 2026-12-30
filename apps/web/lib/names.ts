import { day } from "./format";
import type { Language } from "./site";

export type Pair = readonly [en: string, hi: string];
export const label = (table: Record<string, Pair>) => (lang: Language, key: string) => {
  const pair = Object.hasOwn(table, key) ? table[key] : undefined;
  return pair ? pair[lang === "hi" ? 1 : 0] : key;
};

/** The server names the photos of a site visit in English. All other names are typed by people. */
export function photoLabel(lang: Language, text: string): string {
  const visit = lang === "hi" && /^Staff visit, (.+)$/.exec(text);
  return visit ? `कर्मचारी की विज़िट, ${day(visit[1]!, lang)}` : text;
}

export const TYPES = {
  home: ["House", "मकान"],
  flat: ["Flat", "फ़्लैट"],
  building: ["Whole building", "पूरी इमारत"],
  commercial_unit: ["Shop or office", "दुकान या दफ़्तर"],
  plot: ["Plot", "प्लॉट"],
  farmland: ["Farmland", "खेती की ज़मीन"],
  project: ["Project", "प्रोजेक्ट"],
  pg: ["PG or hostel", "पीजी या हॉस्टल"],
} as const satisfies Record<string, Pair>;
export const typeName = label(TYPES);
