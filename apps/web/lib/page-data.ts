/** What a search engine and a shared link are told about a public page. */
import { COPY } from "./copy";
import { LANGUAGES, type Language, LOCALE, SITE_NAME, SITE_URL } from "./site";

export const pageUrl = (lang: Language, path: string) => `${SITE_URL}/${lang}${path}`;

export interface About {
  lang: Language;
  /** After the language, or a whole address for each language. Left out for a page with no main address. */
  path?: string | ((lang: Language) => string);
  title?: string;
  description?: string;
  index?: boolean;
  /** What /share-picture draws. Ids and fixed words only. */
  picture?: Record<string, string>;
}

export function pageData({ lang, path, title, description, index = true, picture }: About) {
  const text = description ?? COPY[lang].description;
  const name = title ?? `${SITE_NAME}: ${COPY[lang].title}`;
  const address = (to: Language) =>
    typeof path === "function" ? `${SITE_URL}${path(to)}` : pageUrl(to, path as string);
  const image = {
    url: `${SITE_URL}/share-picture${picture ? `?${new URLSearchParams(picture)}` : ""}`,
    width: 1200,
    height: 630,
    alt: name,
  };
  return {
    title,
    description: text,
    robots: `${index ? "index" : "noindex"}, follow`,
    canonical: path === undefined ? undefined : address(lang),
    languages:
      path === undefined
        ? []
        : [...LANGUAGES.map((to) => [to, address(to)] as const), ["x-default", address("en")] as const],
    /** For the picture and words beside a shared link. */
    shared: { site: SITE_NAME, locale: LOCALE[lang].replace("-", "_"), title: name, image },
  };
}
