"use client";

import type { SyntheticEvent } from "react";
import type { Language } from "@/lib/site";

/**
 * The same address in the other language. Filters and the part of the page are known only to the
 * browser and can change after loading, so they are read again each time the link is about to be used.
 */
export function LanguageLink({ to, path, children }: { to: Language; path: string; children: string }) {
  const point = (link: HTMLAnchorElement | null) => {
    if (link)
      link.href = `/${to}${location.pathname.replace(/^\/(en|hi)(?=\/|$)/, "")}${location.search}${location.hash}`;
  };
  const refresh = (event: SyntheticEvent<HTMLAnchorElement>) => point(event.currentTarget);
  return (
    <a
      ref={point}
      // Used before the script has run.
      href={`/${to}${path}`}
      hrefLang={to}
      lang={to}
      onPointerDown={refresh}
      onFocus={refresh}
      onClick={refresh}
      onContextMenu={refresh}
    >
      {children}
    </a>
  );
}
