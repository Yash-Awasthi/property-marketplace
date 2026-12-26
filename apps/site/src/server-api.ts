import { ApiError } from "@/lib/api";
import { ask, namesOf } from "@/lib/kept";
import type { Language } from "@/lib/site";

export { forget } from "@/lib/kept";

/** Reads from the API while a page is being made, as apps/web/lib/server-api.ts does. `from` is the visitor's address. */
export function load<T>(path: string, lang: Language, visitor: Headers, from: string): Promise<T> {
  const agent = visitor.get("user-agent");
  const names = namesOf(path);
  return ask<T>(`${lang}${path}`, path, names, {
    "accept-language": lang,
    "x-forwarded-for": visitor.get("x-forwarded-for") ?? from,
    ...(names ? { "user-agent": "website (preview)" } : agent && { "user-agent": agent }),
  });
}

/** Null when it does not exist. */
export const missing = (error: unknown): null => {
  if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
  throw error;
};
