/** The last searches of this browser. They never leave the device, and go at sign-out and after 30 days. */
export interface Searched {
  /** After the language, with the filters. */
  path: string;
  name: string;
  at: number;
}

const KEY = "searches";
const MOST = 5;
const DAYS = 30;

export function searches(): Searched[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(list)) return [];
    // Only a path of this site, whatever else came to be stored.
    return list.filter(
      (item) =>
        typeof item?.name === "string" &&
        String(item.path).startsWith("/search?") &&
        Date.now() - item.at < DAYS * 86_400_000,
    );
  } catch {
    return [];
  }
}

export function rememberSearch(item: Omit<Searched, "at">) {
  try {
    const list = [{ ...item, at: Date.now() }, ...searches().filter((old) => old.name !== item.name)];
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MOST)));
  } catch {}
}

export function forgetSearches() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
