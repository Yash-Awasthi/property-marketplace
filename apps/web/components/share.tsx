"use client";

import { useState } from "react";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Icon } from "./icon";
import ui from "./ui.module.css";

/** The phone's own list of messengers. Where there is none, the text and link are copied. */
export function Share({ lang, title, text }: { lang: Language; title: string; text: string }) {
  const t = pick(lang);
  const [copied, setCopied] = useState(false);
  const share = async () => {
    // Without the way the reader came here.
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) return await navigator.share({ title, text, url });
      await navigator.clipboard.writeText(`${text} ${url}`);
      setCopied(true);
    } catch {
      // The person closed the list, or the browser refused the copy.
    }
  };
  return (
    <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={share}>
      <Icon name={copied ? "check" : "share-network"} />
      {copied ? t("Link copied", "लिंक कॉपी हुआ") : t("Share", "शेयर करें")}
    </button>
  );
}
