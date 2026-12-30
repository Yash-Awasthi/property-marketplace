/** Answers of the API, kept for public pages. */
import { ApiError } from "./api";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4320";

/**
 * How long an answer for a public page is kept. 0 asks the API for each visit: set PAGE_KEEP_SECONDS=0,
 * or SWITCHES=publicPages=off. Without the secret nothing could clear an answer, so none is kept.
 */
export const KEEP_SECONDS =
  process.env.REFRESH_SECRET && !/(^|,)\s*publicPages\s*=\s*off/.test(process.env.SWITCHES ?? "")
    ? Number(process.env.PAGE_KEEP_SECONDS ?? 300)
    : 0;
const MOST_KEPT = 5000;

interface Kept {
  until: number;
  names: string[];
  answer: Promise<unknown>;
}
// In memory only, so a server that was away starts with nothing old.
const store = new Map<string, Kept>();

/** The reads that are the same for everyone, with the names that clear them (apps/server/src/public-change.ts). */
export function namesOf(path: string): string[] | null {
  const [, kind, id] =
    /^\/(properties|localities)\/([^/?]+)(?:\/(?:history|distances|prices|listings(?=\?)))?(?:\?[^/]*)?$/.exec(path) ??
    [];
  if (id) return [`${kind === "properties" ? "property" : "place"}:${id.toLowerCase()}`];
  if (path === "/budgets") return ["budgets"];
  return /^\/(home|projects|prices|place-steps|districts)(\?|$)/.test(path) ? ["lists"] : null;
}

let alsoForget: ((gone: Set<string>) => void) | undefined;
export const onForget = (run: (gone: Set<string>) => void) => {
  alsoForget = run;
};

export function forget(names: string[]): void {
  const gone = new Set(names);
  alsoForget?.(gone);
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

/** A read without names is the visitor's own, or changes too often, and is asked each time. */
export function ask<T>(key: string, path: string, names: string[] | null, sent: Record<string, string>): Promise<T> {
  if (!names || !KEEP_SECONDS) return request<T>(path, sent);
  const found = store.get(key);
  if (found && found.until > Date.now()) return found.answer as Promise<T>;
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
  return kept.answer as Promise<T>;
}
