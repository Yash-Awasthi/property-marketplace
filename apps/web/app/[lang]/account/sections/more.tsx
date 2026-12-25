"use client";

import { useState } from "react";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

export function MoreButton({ lang, onClick, busy }: { lang: Language; onClick: () => void; busy?: boolean }) {
  const t = pick(lang);
  return (
    <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={onClick}>
      {t("Show more", "और दिखाएँ")}
    </button>
  );
}

/** Pages for a list that the server sends whole. */
export function useShown<T>(lang: Language, items: T[] | undefined, size = 20) {
  const [count, setCount] = useState(size);
  return {
    shown: items?.slice(0, count) ?? [],
    more: (items?.length ?? 0) > count && <MoreButton lang={lang} onClick={() => setCount(count + size)} />,
  };
}
