/** The lists for search engines, with the last good copy of each for when the API is down. */
import { gunzipSync, gzipSync } from "node:zlib";
import { ApiError } from "./api";

const FRESH_MS = 15 * 60_000;
// Compressed, because a full site has many lists of several megabytes.
const copies = new Map<string, { at: number; xml: Buffer }>();

const XML = { "content-type": "application/xml; charset=utf-8" };

export const xmlText = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export async function served(name: string, make: () => Promise<string>): Promise<Response> {
  const kept = copies.get(name);
  const copy = () => new Response(gunzipSync(kept!.xml).toString(), { headers: XML });
  if (kept && Date.now() - kept.at < FRESH_MS) return copy();
  try {
    const xml = await make();
    copies.set(name, { at: Date.now(), xml: gzipSync(xml) });
    return new Response(xml, { headers: XML });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
      return new Response(null, { status: 404 });
    }
    return kept ? copy() : new Response(null, { status: 503, headers: { "retry-after": "600" } });
  }
}
