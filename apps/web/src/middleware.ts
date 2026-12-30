import { defineMiddleware } from "astro:middleware";
import type { MiddlewareNext } from "astro";
import { keepPage, keptPage, keyOf } from "@/lib/kept-pages";
import { pagePolicy, REPORT_ONLY } from "@/lib/page-policy";

/** Astro names the hashes of its own scripts and styles in a policy, of which only they are used. */
const hashes = (policy: string, rule: string) =>
  import.meta.env.DEV
    ? "'unsafe-inline'"
    : (new RegExp(`(?:^|;)\\s*${rule} ([^;]*)`).exec(policy)?.[1]?.match(/'sha\d+-[^']+'/g) ?? []).join(" ");

/** Set while the site is worked on: every page then says so, and the API answers for itself. */
const CLOSED = process.env.MAINTENANCE === "on";

export const onRequest = defineMiddleware(async (visit, next) => {
  const place =
    CLOSED || visit.isPrerendered ? null : keyOf(visit.url, visit.request.method, visit.cookies.get("city")?.value);
  if (!place) return made(visit.url, next);
  return keptPage(place) ?? keepPage(place, () => made(visit.url, next));
});

async function made(url: URL, next: MiddlewareNext): Promise<Response> {
  const page = CLOSED && /^\/(en|hi)?(\/|$)/.test(url.pathname);
  let answer = await (page ? next(`/${url.pathname.startsWith("/hi") ? "hi" : "en"}/back-soon`) : next());
  const told = Number(answer.headers.get("x-page-status"));
  if (told) {
    answer = new Response(answer.body, { status: told, headers: answer.headers });
    answer.headers.delete("x-page-status");
    if (told === 503 || told === 429) answer.headers.set("retry-after", told === 503 ? "300" : "60");
  }
  const { headers } = answer;
  if (!headers.get("content-type")?.startsWith("text/html")) return answer;
  const own = headers.get("content-security-policy") ?? "";
  const policy = pagePolicy({ script: hashes(own, "script-src"), style: hashes(own, "style-src") });
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "private, no-cache, no-store, max-age=0, must-revalidate");
  headers.set(
    "content-security-policy",
    REPORT_ONLY ? "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" : policy,
  );
  if (REPORT_ONLY) headers.set("content-security-policy-report-only", policy);
  headers.set("reporting-endpoints", 'page="/page-report"');
  headers.set("speculation-rules", '"/next-page.json"');
  return answer;
}
