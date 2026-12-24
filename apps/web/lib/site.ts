/** Working name. Replace it here once the real name is chosen and checked for trademarks. */
export const SITE_NAME = "Naksha";

export const LANGUAGES = ["en", "hi"] as const;
export type Language = (typeof LANGUAGES)[number];

export const isLanguage = (value: string): value is Language => (LANGUAGES as readonly string[]).includes(value);

export const LOCALE: Record<Language, string> = { en: "en-IN", hi: "hi-IN" };
