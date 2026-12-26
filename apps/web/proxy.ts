import { randomBytes } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { ask, namesOf } from "@/lib/kept";
import { pagePolicy, REPORT_ONLY } from "@/lib/page-policy";
import { idAtEnd } from "@/lib/paths";

/**
 * A page cannot set its own status, so a property that was removed gets 410 here. The page is the same
 * one, which says so and links to the locality. The answer asked for is the one the page then uses.
 */
async function isGone(request: NextRequest): Promise<boolean> {
  const [, lang, slug = ""] = /^\/(en|hi)\/property\/([^/]+)$/.exec(request.nextUrl.pathname) ?? [];
  const id = idAtEnd(slug);
  // Moves inside the site ask for data only, and keep their status.
  if (!id || request.headers.has("rsc")) return false;
  const path = `/properties/${id}`;
  const from = request.headers.get("x-forwarded-for");
  const property = await ask<{ page?: string }>(`${lang}${path}`, path, namesOf(path), {
    "accept-language": lang!,
    "user-agent": "website (preview)",
    ...(from && { "x-forwarded-for": from }),
  }).catch(() => null);
  return property?.page === "closed";
}

/** Gives each page a number of its own. Next.js reads it from the request and puts it on its scripts. */
export async function proxy(request: NextRequest) {
  const policy = pagePolicy(randomBytes(16).toString("base64"));
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", policy);
  // A visitor must not choose the number.
  headers.delete("content-security-policy-report-only");
  const answer = (await isGone(request))
    ? NextResponse.rewrite(request.nextUrl, { status: 410, request: { headers } })
    : NextResponse.next({ request: { headers } });
  answer.headers.set(REPORT_ONLY ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy", policy);
  if (REPORT_ONLY)
    answer.headers.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
  answer.headers.set("Reporting-Endpoints", 'page="/page-report"');
  return answer;
}

// Pages only. Files are named one by one: a page whose address ends like a file still needs the policy.
export const config = {
  matcher: [
    {
      source:
        "/((?!v1/|_next/static/|fonts/|icons/|offline/|sitemaps/|(?:refresh|page-report|robots\\.txt|sitemap\\.xml|sw\\.js|icon\\.svg)$).*)",
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
  ],
};
