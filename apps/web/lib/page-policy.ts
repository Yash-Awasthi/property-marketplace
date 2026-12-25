import { SITE_URL } from "./site";

/** One release long the browser only reports what it would refuse. Set PAGE_POLICY=report to go back to that. */
export const REPORT_ONLY = process.env.PAGE_POLICY === "report";

const dev = process.env.NODE_ENV === "development";
// Both are set while building, see next.config.ts.
const MAP = process.env.MAP_SUPPLIER === "mappls" ? "https://*.mappls.com" : "";
const EDGE = process.env.STORE_PUBLIC_ORIGIN ?? "";
const STORE = process.env.STORE_ORIGIN ?? "";
const LIVE = dev ? "ws: wss:" : new URL(SITE_URL).origin.replace(/^http/, "ws");

/** What a page may load. A script or style inside a page runs only with the number that the page got. */
export function pagePolicy(number: string): string {
  const own = `'nonce-${number}'`;
  return Object.entries({
    "default-src": ["'self'"],
    "script-src": ["'self'", own, dev && "'unsafe-eval'", MAP],
    // The map draws with styles of its own, and beside a number the browser ignores 'unsafe-inline'.
    "style-src": ["'self'", MAP ? "'unsafe-inline'" : own, MAP],
    "style-src-attr": ["'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", MAP, EDGE],
    "media-src": ["'self'", "blob:", EDGE],
    "font-src": ["'self'", MAP],
    "connect-src": ["'self'", LIVE, "blob:", "data:", MAP, EDGE, STORE],
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["https://my.matterport.com", "https://kuula.co", "https://www.youtube-nocookie.com"],
    "frame-ancestors": ["'none'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "form-action": ["'self'"],
    "report-uri": ["/page-report"],
    "report-to": ["page"],
  })
    .map(([name, from]) => `${name} ${from.filter(Boolean).join(" ")}`)
    .join("; ");
}
