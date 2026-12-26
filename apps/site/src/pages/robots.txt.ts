import type { APIRoute } from "astro";
import { LANGUAGES, SITE_URL } from "@/lib/site";

/** A person's own pages, staff pages and pages that only a private link opens. */
const PRIVATE = ["account", "appeal", "expert-request", "report", "shared-visit", "sign-in", "staff", "stop-change"];

export const GET: APIRoute = () => {
  const closed = LANGUAGES.flatMap((lang) => PRIVATE.map((name) => `/${lang}/${name}`));
  const lines = [
    "User-Agent: *",
    ...["/v1/", ...closed].map((path) => `Disallow: ${path}`),
    "",
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    "",
  ];
  return new Response(lines.join("\n"), { headers: { "content-type": "text/plain" } });
};
