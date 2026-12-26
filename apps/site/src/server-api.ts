import { ApiError } from "@/lib/api";
import { ask, namesOf } from "@/lib/kept";
import type { Language } from "@/lib/site";

export { forget } from "@/lib/kept";

/** Reads from the API while a page is being made. The visitor's own cookies go along when asked for. */
export type Get = <T>(path: string, asVisitor?: boolean) => Promise<T>;

export function reader(visit: { request: Request; clientAddress: string }, lang: Language): Get {
  const { headers } = visit.request;
  const agent = headers.get("user-agent");
  return (path, asVisitor = false) => {
    const names = asVisitor ? null : namesOf(path);
    return ask(`${lang}${path}`, path, names, {
      "accept-language": lang,
      // Limits count the visitor, not this server.
      "x-forwarded-for": headers.get("x-forwarded-for") ?? visit.clientAddress,
      // Robots are told apart by it when views are counted. A public page is counted by the browser instead.
      ...(names ? { "user-agent": "website (preview)" } : agent && { "user-agent": agent }),
      ...(asVisitor && { cookie: headers.get("cookie") ?? "" }),
    });
  };
}

/** For catch: null when it does not exist. */
export const missing = (error: unknown): null => {
  if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
  throw error;
};

export const none = () => null;

/** One value for a name that is given once, several as a list. */
export const queryOf = (url: URL): Record<string, string | string[] | undefined> =>
  Object.fromEntries(
    [...new Set(url.searchParams.keys())].map((key) => {
      const all = url.searchParams.getAll(key);
      return [key, all.length > 1 ? all : all[0]];
    }),
  );
