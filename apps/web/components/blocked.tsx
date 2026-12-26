"use client";

import { useEffect, useState } from "react";
import ui from "@/components/ui.module.css";
import { api, looksSignedIn } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

/** Asked once for the page, whoever on it asks. */
let asked: Promise<string[]> | undefined;

/** Whether the visitor has blocked this person. The page itself is the same for everyone. */
export function useBlocked(sellerId: string): boolean {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!looksSignedIn()) return;
    asked ??= api<{ items: string[] }>("/me/blocks").then(
      (reply) => reply.items,
      () => [],
    );
    void asked.then((ids) => setBlocked(ids.includes(sellerId)));
  }, [sellerId]);
  return blocked;
}

export function BlockedNote({ lang }: { lang: Language }) {
  return <p className={ui.note}>{pick(lang)("You have blocked this person.", "आपने इस व्यक्ति को ब्लॉक किया है।")}</p>;
}

export function SellerBlocked({ lang, sellerId }: { lang: Language; sellerId: string }) {
  return useBlocked(sellerId) ? <BlockedNote lang={lang} /> : null;
}
