import type { APIRoute } from "astro";

/**
 * Tells the browser which next page it may fetch early. Our pages are never stored, and this is the only way that
 * uses such a page. The browser holds back by itself with data saver on. Views are counted by a script of the page,
 * so a page that nobody opens counts nothing.
 */
const RULES = {
  prefetch: [
    {
      where: { href_matches: ["/*/property/*", "/*/locality/*", "/*/projects/*", "/*/guides/*", "/*/legal/*"] },
      // When the pointer rests on the link, or at the touch.
      eagerness: "moderate",
    },
    // A search costs the database more, so only when the link is already being pressed.
    { where: { href_matches: "/*/search\\?*" }, eagerness: "conservative" },
  ],
};

export const GET: APIRoute = () =>
  new Response(JSON.stringify(RULES), {
    headers: { "content-type": "application/speculationrules+json", "cache-control": "public, max-age=86400" },
  });
