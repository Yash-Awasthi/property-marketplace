/**
 * Whole property pages, kept for a moment, so that one that many people open at once is made once.
 * They read no cookie except the chosen city, which is part of the key.
 */
import { KEEP_SECONDS, onForget } from "./kept";
import { idAtEnd } from "./paths";

/** Short, because places, adverts and similar properties on the page have other names than the property. */
const PAGE_SECONDS = Math.min(KEEP_SECONDS, 10);
const MOST_KEPT = 500;

interface Page {
  until: number;
  name: string;
  body?: ArrayBuffer;
  headers?: [string, string][];
}
const pages = new Map<string, Page>();
onForget((gone) => {
  for (const [key, page] of pages) if (gone.has(page.name)) pages.delete(key);
});

/** Null when this page is never kept. An address with a question is always made anew. */
export function keyOf(url: URL, method: string, city: string | undefined): { key: string; name: string } | null {
  if (!PAGE_SECONDS || method !== "GET" || url.search || (city && !/^[0-9a-f-]{36}$/.test(city))) return null;
  const id = idAtEnd(/^\/(?:en|hi)\/property\/([^/]+)$/.exec(url.pathname)?.[1] ?? "");
  return id ? { key: `${url.pathname}|${city ?? ""}`, name: `property:${id.toLowerCase()}` } : null;
}

export function keptPage({ key }: { key: string }): Response | null {
  const page = pages.get(key);
  return page?.body && page.until > Date.now() ? new Response(page.body, { headers: page.headers }) : null;
}

/** The place is taken before the page is made, so a change that arrives meanwhile still removes it. */
export async function keepPage({ key, name }: { key: string; name: string }, make: () => Promise<Response>) {
  const page: Page = { until: Date.now() + PAGE_SECONDS * 1000, name };
  pages.delete(key);
  pages.set(key, page);
  if (pages.size > MOST_KEPT) pages.delete(pages.keys().next().value!);
  const answer = await make();
  if (answer.status !== 200 || answer.headers.has("set-cookie")) {
    if (pages.get(key) === page) pages.delete(key);
    return answer;
  }
  const body = await answer.arrayBuffer();
  page.headers = [...answer.headers];
  page.body = body;
  return new Response(body, { headers: page.headers });
}
