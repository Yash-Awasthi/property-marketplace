import { defineMiddleware } from "astro:middleware";
import { createHash } from "node:crypto";
import type { MiddlewareNext } from "astro";
import { keepPage, keptPage, keyOf } from "@/lib/kept-pages";
import { pagePolicy, REPORT_ONLY } from "@/lib/page-policy";
import { complete, HELD, nameOf, pressed } from "@/lib/send-page";
import { THEME_SCRIPT } from "@/lib/theme";

/** Astro names the hashes of its own scripts and styles in a policy, of which only they are used. */
const hashes = (policy: string, rule: string) =>
  import.meta.env.DEV
    ? "'unsafe-inline'"
    : (new RegExp(`(?:^|;)\\s*${rule} ([^;]*)`).exec(policy)?.[1]?.match(/'sha\d+-[^']+'/g) ?? []).join(" ");

/** Beside a hash 'unsafe-inline' would not count. */
const THEME = import.meta.env.DEV ? "" : ` 'sha256-${createHash("sha256").update(THEME_SCRIPT).digest("base64")}'`;

/** Set while the site is worked on: every page then says so, and the API answers for itself. */
const CLOSED = process.env.MAINTENANCE === "on";

/**
 * Pages that say the same to everybody. A browser may show them again for three minutes (public/sw.js), and go back
 * to them without asking. All others are never stored: they show something of an account, or their address is a secret.
 */
const SAME_FOR_ALL =
  /^\/(en|hi)(\/(search|property|locality|in|projects|places|guides|legal|help|services|tools|commercial|rera|trust|listing-prices|seller|business)(\/.*)?)?$/;

export const onRequest = defineMiddleware(async (visit, next) => {
  const { url, request, cookies, isPrerendered } = visit;
  const place = CLOSED || isPrerendered ? null : keyOf(url, request.method, cookies.get("city")?.value);
  const answer = place ? (keptPage(place) ?? (await keepPage(place, () => made(url, next)))) : await made(url, next);
  if (isPrerendered || import.meta.env.DEV || !answer.headers.get("content-type")?.startsWith("text/html")) {
    return answer;
  }
  const keep = !CLOSED && answer.status === 200 && SAME_FOR_ALL.test(url.pathname);
  // A search in another city sets the cookie, and the page then belongs to the new one.
  return finished(request, answer, keep ? (cookies.get("city")?.value ?? "none") : null);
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
  const policy = pagePolicy({ script: `${hashes(own, "script-src")}${THEME}`, style: hashes(own, "style-src") });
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

/** `city` is null for a page that may not be stored. */
async function finished(request: Request, answer: Response, city: string | null): Promise<Response> {
  const headers = new Headers(answer.headers);
  const html = await answer.text();
  const [more, later] = ["x-parts", "x-later"].map((name) => headers.get(name)?.split(" "));
  for (const name of ["x-parts", "x-later"]) headers.delete(name);
  headers.append("vary", `Accept-Encoding, ${HELD}`);
  if (city !== null) {
    const name = nameOf(html);
    headers.set("etag", name);
    headers.set("cache-control", "private, no-cache");
    headers.set("x-keep", city);
    if (request.headers.get("if-none-match") === name) {
      // The browser puts these headers on the page it holds, whose own policy names the styles that lie in it.
      for (const own of ["content-type", "content-security-policy", "content-security-policy-report-only"]) {
        headers.delete(own);
      }
      return new Response(null, { status: 304, headers });
    }
  }
  const sent = complete(html, request.headers.get(HELD) ?? "", more, later);
  for (const name of ["content-security-policy", "content-security-policy-report-only"]) {
    const policy = headers.get(name);
    // Beside a hash the browser would ignore 'unsafe-inline', which the map needs.
    if (policy) {
      headers.set(
        name,
        policy.replace(/style-src (?![^;]*'unsafe-inline')[^;]*/, (rule) => `${rule} ${sent.hashes.join(" ")}`.trim()),
      );
    }
  }
  if (request.method !== "GET" || !/\bbr\b/.test(request.headers.get("accept-encoding") ?? "")) {
    return new Response(sent.html, { status: answer.status, headers });
  }
  headers.set("content-encoding", "br");
  headers.delete("content-length");
  return new Response(new Uint8Array(await pressed(sent.html)), { status: answer.status, headers });
}
