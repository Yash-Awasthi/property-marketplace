import { forgetWho, looksSignedIn, WHO } from "./signed-in";
import type { Me } from "./types";

/** What the header says of the reader, so that not every page asks for it. */
export interface Who {
  at: number;
  me: Pick<Me, "id" | "status" | "restriction">;
  unread: number;
}
const KEEP_MS = 3 * 60_000;

export function keptWho(): Who | null {
  try {
    if (!looksSignedIn()) forgetWho();
    const who = JSON.parse(sessionStorage.getItem(WHO) ?? "null") as Who | null;
    return who && Date.now() - who.at < KEEP_MS ? who : null;
  } catch {
    return null;
  }
}

export function keepWho({ at, me: { id, status, restriction }, unread }: Who) {
  try {
    sessionStorage.setItem(WHO, JSON.stringify({ at, me: { id, status, restriction }, unread }));
  } catch {}
}
