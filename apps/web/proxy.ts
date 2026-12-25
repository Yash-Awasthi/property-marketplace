import { randomBytes } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { pagePolicy, REPORT_ONLY } from "./lib/page-policy";

/** Gives each page a number of its own. Next.js reads it from the request and puts it on its scripts. */
export function proxy(request: NextRequest) {
  const policy = pagePolicy(randomBytes(16).toString("base64"));
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", policy);
  // A visitor must not choose the number.
  headers.delete("content-security-policy-report-only");
  const answer = NextResponse.next({ request: { headers } });
  answer.headers.set(REPORT_ONLY ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy", policy);
  if (REPORT_ONLY)
    answer.headers.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
  answer.headers.set("Reporting-Endpoints", 'page="/page-report"');
  return answer;
}

// Pages only. Files and the API answer with what next.config.ts says.
export const config = {
  matcher: [
    {
      source: "/((?!v1/|_next/static/|fonts/|refresh$|page-report$|.*\\.[a-z0-9]{2,5}$).*)",
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
  ],
};
