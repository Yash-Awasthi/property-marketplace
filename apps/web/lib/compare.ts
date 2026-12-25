import { api, looksSignedIn } from "./api";
import type { CompareCard } from "./types";

const KEY = "compare";

/** What was chosen on this device without an account. */
export function chosen(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string").slice(0, 4) : [];
  } catch {
    return [];
  }
}

export function forgetChosen() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/** With an account the list is kept there, so that it follows the person to other devices. */
async function keep(ids: string[]): Promise<void> {
  if (looksSignedIn()) {
    await api("/me/comparison", { method: "PUT", body: { properties: ids } });
    return forgetChosen();
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {}
}

interface Ids {
  items: { id: string }[];
}

/** The list as it is now: that of the account, and after it what was chosen here before signing in. */
export async function comparing(): Promise<string[]> {
  const here = chosen();
  if (!looksSignedIn()) return here;
  const { items } = await api<Ids>("/me/comparison");
  const kept = items.map((item) => item.id);
  if (!here.length) return kept;
  // The account refuses a list with a property that has closed since.
  const open = await api<Ids>(`/properties?ids=${here.join(",")}`).catch(() => ({ items: [] }));
  return [...new Set([...kept, ...open.items.map((item) => item.id)])].slice(0, 4);
}

/** Adds or takes out one, on top of what other devices did meanwhile. Four is the most. */
export async function choose(id: string, add: boolean): Promise<string[]> {
  const before = await comparing();
  if (before.includes(id) === add || (add && before.length >= 4)) return before;
  const next = add ? [...before, id] : before.filter((item) => item !== id);
  await keep(next);
  return next;
}

/**
 * Takes one out of `listed`, which is what the account holds, or else out of the person's own list.
 * A list that does not hold it is left alone: a shared link must not replace the person's own.
 */
export async function drop(id: string, listed?: string[]): Promise<void> {
  const from = listed ?? (await comparing());
  if (from.includes(id)) await keep(from.filter((item) => item !== id));
}

/** Null when no offer is left, so that no date is made up. */
export const confirmedOn = (card: Pick<CompareCard, "page" | "confirmed">): string | null =>
  card.page === "closed" ? null : card.confirmed || null;
