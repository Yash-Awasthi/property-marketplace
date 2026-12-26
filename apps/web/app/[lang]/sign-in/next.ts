import type { Language } from "@/lib/site";

/**
 * Where a person goes after signing in. Only a path on this site: "//other.example" and "/\other.example"
 * would leave it. The language may have been changed on that page, and the reader goes on in that one.
 */
export const nextOf = (next: unknown, lang: Language) =>
  typeof next === "string" && /^\/(?:en|hi)(?:\/[\w\-/]*)?(?:\?[\w\-=&%.,;+]*)?$/.test(next)
    ? next.replace(/^\/(?:en|hi)/, `/${lang}`)
    : `/${lang}/account`;
