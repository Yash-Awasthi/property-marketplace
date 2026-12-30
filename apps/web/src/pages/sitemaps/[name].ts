import type { APIRoute } from "astro";
import { ApiError } from "@/lib/api";
import { type Intent, type Kind, placePath, propertyPath } from "@/lib/paths";
import { type Get, reader } from "@/lib/server-api";
import { LANGUAGES, type Language, SITE_URL } from "@/lib/site";
import { served, xmlText } from "@/lib/site-list";

const PAGES = [
  "",
  "/search",
  "/search?intent=rent",
  "/projects",
  "/commercial",
  "/prices",
  "/list",
  "/trust",
  "/help",
  "/guides",
  "/tools",
  "/rera",
];

interface Entry {
  path: (lang: Language) => string;
  changed?: string;
}
interface Item {
  id: string;
  place: string;
  type: Kind;
  intent: Intent;
  nameEn: string;
  district: string;
  changed: string;
}

const under = (path: string): Entry["path"] => {
  return (lang) => `/${lang}${path}`;
};

async function entries(name: string, get: Get): Promise<Entry[]> {
  if (name === "pages") return PAGES.map((path) => ({ path: under(path) }));
  const { items } = await get<{ items: Item[] }>(`/sitemap/${name}`);
  return items.map((item) => ({
    changed: item.changed,
    path: name.startsWith("places")
      ? (lang) => placePath(lang, item.type, item.intent, { ...item, id: item.place })
      : name.startsWith("sellers")
        ? under(`/seller/${item.id}`)
        : name.startsWith("projects")
          ? under(`/projects/${item.id}`)
          : (lang) => propertyPath(lang, item),
  }));
}

const address = (path: string) => xmlText(`${SITE_URL}${path}`);

function url({ path, changed }: Entry) {
  const languages = [...LANGUAGES.map((lang) => [lang, path(lang)]), ["x-default", path("en")]]
    .map(([lang, to]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${address(to!)}"/>`)
    .join("");
  const last = changed ? `<lastmod>${new Date(changed).toISOString()}</lastmod>` : "";
  return `<url><loc>${address(path("en"))}</loc>${last}${languages}</url>`;
}

export const GET: APIRoute = (visit) => {
  const name = /^(pages|(?:properties|projects|places|sellers)-\d{1,5})\.xml$/.exec(visit.params.name ?? "")?.[1];
  if (!name) return new Response(null, { status: 404 });
  return served(name, async () => {
    const list = await entries(name, reader(visit, "en"));
    // A part that has emptied since the index was made. An empty list is never sent.
    if (!list.length) throw new ApiError(404, { code: "NOT_FOUND" });
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${list.map(url).join("\n")}\n</urlset>\n`;
  });
};
