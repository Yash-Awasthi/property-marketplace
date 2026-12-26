import { defineMiddleware } from "astro:middleware";
import { pagePolicy, REPORT_ONLY } from "@/lib/page-policy";

const hashes = (policy: string, rule: string) =>
  (new RegExp(`(?:^|;)\\s*${rule} ([^;]*)`).exec(policy)?.[1]?.match(/'sha\d+-[^']+'/g) ?? []).join(" ");

/** The page policy of the present website, with the hashes of the page's own scripts in place of the number. */
export const onRequest = defineMiddleware(async (_context, next) => {
  const answer = await next();
  if (!answer.headers.get("content-type")?.startsWith("text/html")) return answer;
  answer.headers.set("content-type", "text/html; charset=utf-8");
  answer.headers.set("cache-control", "private, no-cache, no-store, max-age=0, must-revalidate");
  const own = answer.headers.get("content-security-policy") ?? "";
  const policy = pagePolicy("own")
    .split("; ")
    .map((rule) =>
      rule.replace("'nonce-own'", import.meta.env.DEV ? "'unsafe-inline'" : hashes(own, rule.split(" ")[0]!)),
    )
    .join("; ");
  answer.headers.delete("content-security-policy");
  answer.headers.set(REPORT_ONLY ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy", policy);
  if (REPORT_ONLY)
    answer.headers.set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
  answer.headers.set("Reporting-Endpoints", 'page="/page-report"');
  return answer;
});
