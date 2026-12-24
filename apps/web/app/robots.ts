import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

const PRIVATE = ["account", "staff", "report", "shared-visit", "sign-in"];

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: ["/v1/", ...PRIVATE.flatMap((name) => [`/en/${name}`, `/hi/${name}`])] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
