import { SITE_URL } from "./site";

/** One release long the browser only reports what it would refuse. Set PAGE_POLICY=report to go back to that. */
export const REPORT_ONLY = process.env.PAGE_POLICY === "report";

const dev = process.env.NODE_ENV === "development";
// Both are set while building, see astro.config.mjs.
const MAPS: Record<string, string> = {
  mappls: "https://*.mappls.com",
  google: "https://*.googleapis.com https://*.gstatic.com",
};
const OWN_MAP = process.env.MAP_SUPPLIER === "own" && process.env.MAP_KEY?.startsWith("https:");
const MAP = OWN_MAP ? new URL(process.env.MAP_KEY!).origin : (MAPS[process.env.MAP_SUPPLIER ?? ""] ?? "");
const EDGE = process.env.STORE_PUBLIC_ORIGIN ?? "";
const STORE = process.env.STORE_ORIGIN ?? "";
const LIVE = dev ? "ws: wss:" : new URL(SITE_URL).origin.replace(/^http/, "ws");

/**
 * What a page may load. A script or style inside a page runs only when `own` names its hash. The hashes are
 * fixed when the site is built, so a script that somebody inserts has none.
 */
export function pagePolicy(own: { script: string; style: string }): string {
  return Object.entries({
    "default-src": ["'self'"],
    "script-src": ["'self'", own.script, dev && "'unsafe-eval'", MAP],
    // The map draws with styles of its own, and beside a hash the browser ignores 'unsafe-inline'.
    "style-src": ["'self'", MAP ? "'unsafe-inline'" : own.style, MAP],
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
