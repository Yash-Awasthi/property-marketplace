import "server-only";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { ApiError } from "./api";
import type { Language } from "./site";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4320";

/** Reads from the API while a page is being made. The visitor's own cookies go along when asked for. */
export async function load<T>(path: string, lang: Language, asVisitor = false): Promise<T> {
  // Answers change all the time, so these pages are made for each visit and never during the build.
  await connection();
  // Limits count the visitor, not this server.
  const visitor = await headers();
  const from = visitor.get("x-forwarded-for");
  const agent = visitor.get("user-agent");
  const response = await fetch(`${API_URL}/v1${path}`, {
    headers: {
      "accept-language": lang,
      ...(from && { "x-forwarded-for": from }),
      // Robots are told apart by it when views are counted.
      ...(agent && { "user-agent": agent }),
      ...(asVisitor && { cookie: (await cookies()).toString() }),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!response) throw new ApiError(503, { code: "OFFLINE" });
  const body = await response.json();
  if (!response.ok) throw new ApiError(response.status, body);
  return body as T;
}

/** The same, but null when it does not exist. */
export const loadOrNull = <T>(path: string, lang: Language, asVisitor = false): Promise<T | null> =>
  load<T>(path, lang, asVisitor).catch((error: unknown) => {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  });
