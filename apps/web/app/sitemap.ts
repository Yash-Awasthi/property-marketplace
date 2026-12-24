import type { MetadataRoute } from "next";
import { load } from "@/lib/server-api";
import { LANGUAGES, SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { items } = await load<{ items: { id: string; updatedAt: string }[] }>("/sitemap", "en");
  const pages = ["", "/search", "/list", "/trust", "/guides"].map((path) => ({ path, lastModified: undefined }));
  const properties = items.map((item) => ({ path: `/property/${item.id}`, lastModified: item.updatedAt }));
  return [...pages, ...properties].map(({ path, lastModified }) => ({
    url: `${SITE_URL}/en${path}`,
    lastModified,
    alternates: { languages: Object.fromEntries(LANGUAGES.map((lang) => [lang, `${SITE_URL}/${lang}${path}`])) },
  }));
}
