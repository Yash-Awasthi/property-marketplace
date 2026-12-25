import { load } from "@/lib/server-api";
import { SITE_URL } from "@/lib/site";
import { served, xmlText } from "@/lib/site-list";

export const dynamic = "force-dynamic";

/** The list of the lists. */
export function GET() {
  return served("index", async () => {
    const { groups } = await load<{ groups: string[] }>("/sitemap", "en");
    const lists = ["pages", ...groups].map(
      (name) => `<sitemap><loc>${xmlText(`${SITE_URL}/sitemaps/${name}.xml`)}</loc></sitemap>`,
    );
    return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lists.join("\n")}\n</sitemapindex>\n`;
  });
}
