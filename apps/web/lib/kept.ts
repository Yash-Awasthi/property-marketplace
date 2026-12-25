/** Answers of the API, kept for public pages. Apart from server-api.ts so that the proxy can use it too. */
import { ApiError } from "./api";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4320";

/**
 * How long an answer for a public page is kept. 0 asks the API for each visit: set PAGE_KEEP_SECONDS=0,
 * or SWITCHES=publicPages=off. Without the secret nothing could clear an answer, so none is kept.
 */
const KEEP_SECONDS =
  process.env.REFRESH_SECRET && !/(^|,)\s*publicPages\s*=\s*off/.test(process.env.SWITCHES ?? "")
    ? Number(process.env.PAGE_KEEP_SECONDS ?? 300)
    : 0;
const MOST_KEPT = 5000;

interface Kept {
  until: number;
  names: string[];
  answer: Promise<unknown>;
}
// In memory only, so a server that was away starts with nothing old. Pages and the route that clears
// are built apart, so the store is shared through the process.
const shared = globalThis as { keptAnswers?: Map<string, Kept> };
shared.keptAnswers ??= new Map();
const store = shared.keptAnswers;

/** The reads that are the same for everyone, with the names that clear them (apps/server/src/public-change.ts). */
export function namesOf(path: string): string[] | null {
  const [, kind, id] =
    /^\/(properties|localities)\/([^/?]+)(?:\/(?:history|distances|prices|listings(?=\?)))?(?:\?[^/]*)?$/.exec(path) ??
    [];
  if (id) return [`${kind === "properties" ? "property" : "place"}:${id.toLowerCase()}`];
  return /^\/(home|projects|prices)(\?|$)/.test(path) ? ["lists"] : null;
}

export function forget(names: string[]): void {
  const gone = new Set(names);
  for (const [key, kept] of store) if (kept.names.some((name) => gone.has(name))) store.delete(key);
}

export async function request<T>(path: string, sent: Record<string, string>): Promise<T> {
  const response = await fetch(`${API_URL}/v1${path}`, {
    headers: sent,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response) throw new ApiError(503, { code: "OFFLINE" });
  const body = await response.json();
  if (!response.ok) throw new ApiError(response.status, body);
  return body as T;
}

/** A kept refusal may come from the proxy, which is built apart and so has its own ApiError. */
function ofHere(error: unknown): never {
  const other = error as Partial<ApiError>;
  if (error instanceof ApiError || !other.status) throw error;
  throw new ApiError(other.status, other.extra ?? {});
}

/** A read without names is the visitor's own, or changes too often, and is asked each time. */
export function ask<T>(key: string, path: string, names: string[] | null, sent: Record<string, string>): Promise<T> {
  if (!names || !KEEP_SECONDS) return request<T>(path, sent);
  const found = store.get(key);
  if (found && found.until > Date.now()) return (found.answer as Promise<T>).catch(ofHere);
  // Kept from before the answer is there: visitors at the same moment ask once, and a change that
  // arrives meanwhile still removes it.
  const kept: Kept = { until: Date.now() + KEEP_SECONDS * 1000, names, answer: request<T>(path, sent) };
  store.delete(key);
  store.set(key, kept);
  if (store.size > MOST_KEPT) store.delete(store.keys().next().value!);
  kept.answer.catch((error: unknown) => {
    const missing = error instanceof ApiError && (error.status === 404 || error.status === 400);
    if (!missing && store.get(key) === kept) store.delete(key);
  });
  return (kept.answer as Promise<T>).catch(ofHere);
}
