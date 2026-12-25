import { api, looksSignedIn } from "./api";
import type { CompareCard } from "./types";

const KEY = "compare";

/** Kept on this device, so comparing needs no account. */
export function chosen(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string").slice(0, 4) : [];
  } catch {
    return [];
  }
}

async function keep(ids: string[]): Promise<void> {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {}
  // With an account the list follows the person to other devices.
  if (looksSignedIn()) await api("/me/comparison", { method: "PUT", body: { properties: ids } });
}

export function choose(ids: string[]): string[] {
  const next = ids.slice(0, 4);
  // Losing the copy in the account loses nothing here.
  keep(next).catch(() => {});
  return next;
}

/**
 * Takes one out of `listed`, which is what the account holds, or else out of this device's list.
 * A list that does not hold it is left alone: a shared link must not replace the person's own.
 */
export async function drop(id: string, listed = chosen()): Promise<void> {
  if (listed.includes(id)) await keep(listed.filter((item) => item !== id));
}

/** Null when no offer is left, so that no date is made up. */
export const confirmedOn = (card: Pick<CompareCard, "page" | "confirmed">): string | null =>
  card.page === "closed" ? null : card.confirmed || null;
