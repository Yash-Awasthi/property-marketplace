import "server-only";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { ApiError } from "./api";
import { ask, namesOf } from "./kept";
import type { Language } from "./site";

export { forget } from "./kept";

/** Reads from the API while a page is being made. The visitor's own cookies go along when asked for. */
export async function load<T>(path: string, lang: Language, asVisitor = false): Promise<T> {
  // Answers change all the time, so these pages are made for each visit and never during the build.
  await connection();
  // Limits count the visitor, not this server.
  const visitor = await headers();
  const from = visitor.get("x-forwarded-for");
  const agent = visitor.get("user-agent");
  const names = asVisitor ? null : namesOf(path);
  const sent: Record<string, string> = {
    "accept-language": lang,
    ...(from && { "x-forwarded-for": from }),
    // Robots are told apart by it when views are counted. A public page is counted by the browser instead.
    ...(names ? { "user-agent": "website (preview)" } : agent && { "user-agent": agent }),
    ...(asVisitor && { cookie: (await cookies()).toString() }),
  };
  return ask<T>(`${lang}${path}`, path, names, sent);
}

/** The same, but null when it does not exist. */
export const loadOrNull = <T>(path: string, lang: Language, asVisitor = false): Promise<T | null> =>
  load<T>(path, lang, asVisitor).catch((error: unknown) => {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  });
