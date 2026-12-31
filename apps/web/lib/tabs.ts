import { useEffect, useState } from "react";
import { forgetWho } from "./signed-in";

export interface Tab {
  name: string;
  id: string;
}

/** Pressed plainly, to stay in this window. */
const plain = (event: MouseEvent) =>
  event.button === 0 && !event.defaultPrevented && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);

/**
 * Opens another tab of the account or the control panel without a new page, so that only its answers cross the line.
 * `takes` says whether the tab can be shown here. Any other link goes on as always.
 */
export function useTab(
  base: string,
  first: Tab,
  takes: (name: string) => boolean,
  opened: (name: string) => void,
  soon: (name: string) => unknown = () => {},
): Tab {
  const [tab, setTab] = useState(first);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the functions stay the same in what they do
  useEffect(() => {
    const read = (path: string): Tab | null => {
      if (path !== base && !path.startsWith(`${base}/`)) return null;
      const [name = "", id = "", ...rest] = path.slice(base.length + 1).split("/");
      return rest.length ? null : { name, id };
    };
    const show = (next: Tab) => {
      setTab(next);
      // The number of new notices in the header counts for the page before.
      for (const old of document.querySelectorAll("a[data-account] [data-unread]")) if (!next.name) old.remove();
      if (!next.name) forgetWho();
      opened(next.name);
    };
    const press = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.("a");
      if (!link || !plain(event) || link.target || link.hasAttribute("download") || link.origin !== location.origin)
        return;
      const next = read(link.pathname);
      if (!next || next.id || link.search || link.hash || !takes(next.name)) return;
      event.preventDefault();
      if (link.pathname !== location.pathname) history.pushState(null, "", link.href);
      show(next);
      scrollTo(0, 0);
    };
    const near = ({ target }: Event) => {
      const next = read((target as Element).closest?.("a")?.pathname ?? "");
      if (next && !next.id) void soon(next.name);
    };
    const back = () => {
      const next = read(location.pathname);
      if (next && (next.id === first.id || !next.id)) show(next);
      else location.reload();
    };
    document.addEventListener("click", press);
    document.addEventListener("pointerdown", near, { passive: true });
    addEventListener("popstate", back);
    return () => {
      document.removeEventListener("pointerdown", near);
      document.removeEventListener("click", press);
      removeEventListener("popstate", back);
    };
  }, [base]);
  return tab;
}
