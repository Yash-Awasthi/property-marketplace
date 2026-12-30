/** What this device adds to the saved properties: the prices as last seen, and private notes. Neither leaves it. */
import type { CompareCard } from "./types";

// Not the prefix of drafts, which end after a week. These stay until the account is signed out.
const PREFIX = "mine:";
const PRICES = `${PREFIX}saved-prices`;
const SHOWN_MS = 24 * 3_600_000;

interface Seen {
  paise: number;
  at: number;
  /** The price before the last change, which is told for a day. */
  before?: { paise: number; at: number };
}

export interface PriceChange {
  paise: number;
  since: string;
}

type Priced = Pick<CompareCard, "id" | "saleLow" | "rentLow">;

/** The changes since the last look, and today's prices kept for the next one. */
export function priceChanges(homes: Priced[], now = Date.now()): Record<string, PriceChange> {
  let kept: Record<string, Seen> = {};
  try {
    kept = JSON.parse(localStorage.getItem(PRICES) ?? "{}") ?? {};
  } catch {}
  const next: Record<string, Seen> = {};
  const changes: Record<string, PriceChange> = {};
  for (const home of homes) {
    const paise = home.saleLow ?? home.rentLow;
    if (paise === null) continue;
    const old = kept[home.id];
    const seen: Seen =
      !old || old.paise === paise
        ? { ...old, paise, at: old?.at ?? now }
        : { paise, at: now, before: { paise: old.paise, at: old.at } };
    if (seen.before && now - seen.at >= SHOWN_MS) delete seen.before;
    next[home.id] = seen;
    if (seen.before)
      changes[home.id] = { paise: paise - seen.before.paise, since: new Date(seen.before.at).toISOString() };
  }
  try {
    localStorage.setItem(PRICES, JSON.stringify(next));
  } catch {}
  return changes;
}

export function noteOf(id: string): string {
  try {
    return localStorage.getItem(`${PREFIX}note:${id}`) ?? "";
  } catch {
    return "";
  }
}

export function writeNote(id: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(`${PREFIX}note:${id}`, text);
    else localStorage.removeItem(`${PREFIX}note:${id}`);
  } catch {}
}

export function forgetNotes() {
  try {
    for (const name of Object.keys(localStorage)) if (name.startsWith(PREFIX)) localStorage.removeItem(name);
  } catch {}
}
