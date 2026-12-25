import type { MetadataRoute } from "next";
import { LANGUAGES, SITE_URL } from "@/lib/site";

/** A person's own pages, staff pages and pages that only a private link opens. */
const PRIVATE = ["account", "appeal", "expert-request", "report", "shared-visit", "sign-in", "staff", "stop-change"];

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      disallow: ["/v1/", ...LANGUAGES.flatMap((lang) => PRIVATE.map((name) => `/${lang}/${name}`))],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
