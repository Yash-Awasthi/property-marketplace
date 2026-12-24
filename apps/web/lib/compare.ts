import { api, looksSignedIn } from "./api";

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

export function choose(ids: string[]): string[] {
  const next = ids.slice(0, 4);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {}
  // With an account the list follows the person to other devices. Losing this copy loses nothing here.
  if (looksSignedIn()) api("/me/comparison", { method: "PUT", body: { properties: next } }).catch(() => {});
  return next;
}
