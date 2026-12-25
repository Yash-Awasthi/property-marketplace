/** Read by public/offline/page.js. Removed with the drafts at sign-out, and after seven days. */
const NAME = "kept:offline-saved";
const MOST = 50;

/** Names and places of the saved properties, for a phone without a connection. Never a price. */
export function keepOffline(items: { name: string; place: string }[]) {
  try {
    localStorage.setItem(NAME, JSON.stringify({ at: Date.now(), value: items.slice(0, MOST) }));
  } catch {}
  navigator.serviceWorker?.register("/sw.js").catch(() => {});
}
