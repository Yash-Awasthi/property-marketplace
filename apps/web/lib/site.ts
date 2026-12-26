/** The browser knows no settings, so each page carries the name. */
const onPage = typeof document === "undefined" ? undefined : document.documentElement.dataset.site;

/** The server reads the same setting. The default is a working name, not yet checked for trademarks. */
export const SITE_NAME = process.env.SITE_NAME || onPage || "Naksha";

/** Longitude and latitude of the city of the site, where the map opens when there is nothing to show. */
export const SITE_CENTER = (process.env.SITE_CENTER || "81.6296,21.2514").split(",").map(Number) as [number, number];

/** Read when the site starts, so one build can run at any address. */
export const SITE_URL = process.env.SITE_URL ?? "http://localhost:4310";

export const LANGUAGES = ["en", "hi"] as const;
export type Language = (typeof LANGUAGES)[number];

export const isLanguage = (value: string): value is Language => (LANGUAGES as readonly string[]).includes(value);

export const LOCALE: Record<Language, string> = { en: "en-IN", hi: "hi-IN" };
