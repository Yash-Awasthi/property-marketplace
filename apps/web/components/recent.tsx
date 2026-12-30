"use client";

import { type ReactNode, useEffect, useState } from "react";
import { pick } from "@/lib/pick";
import { forgetRecent, recent, type Seen } from "@/lib/recent";
import type { Language } from "@/lib/site";
import styles from "./similar.module.css";
import ui from "./ui.module.css";

/** Without `forget` it is the empty box of the home page, which src/home.ts fills. */
export function RecentBox({ lang, forget, children }: { lang: Language; forget?: () => void; children?: ReactNode }) {
  const t = pick(lang);
  return (
    <section
      className={forget ? ui.section : styles.home}
      aria-label={t("Seen lately", "हाल में देखी गई")}
      data-recent={forget ? undefined : ""}
      hidden={!forget}
    >
      <h2>{t("Seen lately", "हाल में देखी गई")}</h2>
      <ul className={styles.recent}>{children}</ul>
      <p className={ui.help}>
        {t("This list is only on this device.", "यह सूची केवल इसी डिवाइस पर है।")}{" "}
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={forget}>
          {t("Forget it", "इसे मिटाएँ")}
        </button>
      </p>
    </section>
  );
}

export function Recent({ lang }: { lang: Language }) {
  const [items, setItems] = useState<Seen[]>([]);
  useEffect(() => setItems(recent()), []);
  if (!items.length) return null;
  return (
    <RecentBox
      lang={lang}
      forget={() => {
        forgetRecent();
        setItems([]);
      }}
    >
      {items.map((item) => (
        <li key={item.id}>
          <a href={`/${lang}${item.path}`}>{item.name}</a>
        </li>
      ))}
    </RecentBox>
  );
}
