import { useMemo, useSyncExternalStore } from "react";
import { followAddress } from "./follow-address";

/** What follows the ? in the address, also after a script changed it. Empty on the server. */
export function useSearchParams() {
  const search = useSyncExternalStore(
    followAddress,
    () => location.search,
    () => "",
  );
  return useMemo(() => new URLSearchParams(search), [search]);
}
