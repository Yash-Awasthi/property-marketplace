"use client";

import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, restrictionReason } from "@/lib/text";
import type { Me } from "@/lib/types";
import styles from "./chrome.module.css";

export function RestrictionMark({ lang, restriction }: { lang: Language; restriction: Me["restriction"] }) {
  const t = pick(lang);
  // The time by which a person looks at it, not the end of the restriction.
  const until = restriction?.until;
  const reason = restriction?.reason;
  return (
    <p className={styles.mark}>
      <strong>{t("Your account is restricted.", "आपके खाते पर रोक है।")}</strong>
      {reason && <span>{restrictionReason(lang, reason)}</span>}
      {until && (
        <span>
          {t(`A person will review this by ${day(until, lang)}.`, `${day(until, lang)} तक हमारा कोई साथी इसे देखेगा।`)}
        </span>
      )}
      <a href={`/${lang}/appeal`}>{t("Appeal this decision", "इस फ़ैसले पर अपील करें")}</a>
    </p>
  );
}
