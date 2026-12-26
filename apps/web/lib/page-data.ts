/** What a search engine and a shared link are told about a public page. */
import type { Metadata } from "next";
import { connection } from "next/server";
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

export async function pageData({ lang, path, title, description, index = true, picture }: About): Promise<Metadata> {
  // The site's address is read when it starts, so no page with one is made during the build.
  await connection();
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
    ...(title && { title }),
    description: text,
    robots: { index, follow: true },
    ...(path !== undefined && {
      alternates: {
        canonical: address(lang),
        languages: {
          ...Object.fromEntries(LANGUAGES.map((to) => [to, address(to)])),
          "x-default": address("en"),
        },
      },
    }),
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: LOCALE[lang].replace("-", "_"),
      title: name,
      description: text,
      images: [image],
      ...(path !== undefined && { url: address(lang) }),
    },
    twitter: { card: "summary_large_image", title: name, description: text, images: [image.url] },
  };
}
