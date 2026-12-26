import { useMemo, useSyncExternalStore } from "react";

const CHANGED = "address-changed";
let heard = false;

/** The browser tells nobody when a script changes the address, so both ways to do that say it here. */
function follow(run: () => void) {
  if (!heard) {
    heard = true;
    for (const way of ["pushState", "replaceState"] as const) {
      const change = history[way];
      history[way] = function (...given) {
        change.apply(this, given);
        dispatchEvent(new Event(CHANGED));
      };
    }
  }
  addEventListener(CHANGED, run);
  addEventListener("popstate", run);
  return () => {
    removeEventListener(CHANGED, run);
    removeEventListener("popstate", run);
  };
}

/** What the hook of the same name in Next.js does. Empty on the server. */
export function useSearchParams() {
  const search = useSyncExternalStore(
    follow,
    () => location.search,
    () => "",
  );
  return useMemo(() => new URLSearchParams(search), [search]);
}
