/** What this browser looked at. It never leaves the device, and goes at sign-out and after 30 days. */
export interface Seen {
  id: string;
  path: string;
  name: string;
  at: number;
}

const KEY = "recent";
const MOST = 12;
const DAYS = 30;

export function recent(): Seen[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.filter((item) => typeof item?.id === "string" && Date.now() - item.at < DAYS * 86_400_000);
  } catch {
    return [];
  }
}

export function remember(item: Omit<Seen, "at">) {
  try {
    const list = [{ ...item, at: Date.now() }, ...recent().filter((old) => old.id !== item.id)];
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MOST)));
  } catch {}
}

export function forgetRecent() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
