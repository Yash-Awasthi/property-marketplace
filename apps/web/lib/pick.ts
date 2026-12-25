import type { Language } from "./site";

/** Keeps both languages side by side, so neither can be forgotten. */
export type Pick = (en: string, hi: string) => string;
const PICKS: Record<Language, Pick> = { en: (en) => en, hi: (_en, hi) => hi };
/** The same function each time, so effects that use it do not run again. */
export const pick = (lang: Language): Pick => PICKS[lang];
