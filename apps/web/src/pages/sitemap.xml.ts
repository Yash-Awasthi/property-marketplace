import type { APIRoute } from "astro";
import { reader } from "@/lib/server-api";
import { SITE_URL } from "@/lib/site";
import { served, xmlText } from "@/lib/site-list";

/** The list of the lists. */
export const GET: APIRoute = (visit) =>
  served("index", async () => {
    const { groups } = await reader(visit, "en")<{ groups: string[] }>("/sitemap");
    const lists = ["pages", ...groups].map(
      (name) => `<sitemap><loc>${xmlText(`${SITE_URL}/sitemaps/${name}.xml`)}</loc></sitemap>`,
    );
    return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lists.join("\n")}\n</sitemapindex>\n`;
  });
