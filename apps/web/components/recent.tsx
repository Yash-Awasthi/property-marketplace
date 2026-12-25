"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { forgetRecent, recent, remember, type Seen } from "@/lib/recent";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "./similar.module.css";
import ui from "./ui.module.css";

/** Put on the page of a property. `path` has no language, so the list works in both. */
export function RememberSeen({ id, path, name }: Omit<Seen, "at">) {
  useEffect(() => remember({ id, path, name }), [id, path, name]);
  return null;
}

export function Recent({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [items, setItems] = useState<Seen[]>([]);
  useEffect(() => {
    const seen = recent();
    if (!seen.length) return;
    api<{ recentlySeen: boolean }>("/features").then(
      (features) => features.recentlySeen && setItems(seen),
      () => {},
    );
  }, []);
  if (!items.length) return null;
  return (
    <section className={ui.section} aria-label={t("Seen lately", "हाल में देखी गई")}>
      <h2>{t("Seen lately", "हाल में देखी गई")}</h2>
      <ul className={styles.recent}>
        {items.map((item) => (
          <li key={item.id}>
            <a href={`/${lang}${item.path}`}>{item.name}</a>
          </li>
        ))}
      </ul>
      <p className={ui.help}>
        {t("This list is only on this device.", "यह सूची केवल इसी डिवाइस पर है।")}{" "}
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          onClick={() => {
            forgetRecent();
            setItems([]);
          }}
        >
          {t("Forget it", "इसे मिटाएँ")}
        </button>
      </p>
    </section>
  );
}
