"use client";

import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { looksSignedIn } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Me } from "@/lib/types";
import styles from "./chrome.module.css";
import ui from "./ui.module.css";
import { useLoad } from "./use";

interface Account {
  signedIn: boolean;
  unread: number;
  me: Me | null;
}

const Context = createContext<Account>({ signedIn: false, unread: 0, me: null });

/** Pages are the same for everyone, so the browser finds out who is looking, once for the whole header. */
export function AccountState({ lang, children }: { lang: Language; children: ReactNode }) {
  const [seen, setSeen] = useState({ signedIn: false, onNotices: false });
  useEffect(() => setSeen({ signedIn: looksSignedIn(), onNotices: location.pathname === `/${lang}/account` }), [lang]);
  const me = useLoad<Me>(seen.signedIn ? "/me" : null);
  // The page of notices marks all of them read, so a number there would be out of date at once.
  const notices = useLoad<{ unread: number }>(seen.signedIn && !seen.onNotices ? "/me/notifications" : null);
  return (
    <Context value={{ signedIn: seen.signedIn, unread: notices.data?.unread ?? 0, me: me.data }}>{children}</Context>
  );
}

export function AccountLink({ lang }: { lang: Language }) {
  const { signedIn, unread } = useContext(Context);
  const t = pick(lang);
  if (!signedIn) return <a href={`/${lang}/sign-in`}>{t("Sign in", "साइन इन")}</a>;
  return (
    <a className={styles.account} href={`/${lang}/account`}>
      {t("My account", "मेरा खाता")}
      {unread > 0 && (
        <>
          <span className={styles.count} aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
          <span className={ui.hidden}>
            {t(`, ${unread} unread ${unread === 1 ? "notice" : "notices"}`, `, ${unread} बिना पढ़ी सूचनाएँ`)}
          </span>
        </>
      )}
    </a>
  );
}

const REASONS: Record<string, readonly [en: string, hi: string]> = {
  payment_requests: [
    "Several of your messages asked for money in a way we warn about.",
    "आपके कई संदेशों में उस तरह पैसे माँगे गए, जिससे हम सावधान करते हैं।",
  ],
  under_age: ["We were told that you are under 18.", "हमें बताया गया कि आपकी उम्र 18 साल से कम है।"],
  other: ["Our team made this decision.", "यह फ़ैसला हमारी टीम ने लिया।"],
};

export function AccountMark({ lang }: { lang: Language }) {
  const { me } = useContext(Context);
  const t = pick(lang);
  if (me?.status !== "restricted") return null;
  // The time by which a person looks at it, not the end of the restriction.
  const until = me.restriction?.until;
  const reason = me.restriction?.reason;
  return (
    <p className={styles.mark}>
      <strong>{t("Your account is restricted.", "आपके खाते पर रोक है।")}</strong>
      {reason && <span>{REASONS[reason] ? t(...REASONS[reason]) : reason}</span>}
      {until && (
        <span>
          {t(`A person will review this by ${day(until, lang)}.`, `${day(until, lang)} तक हमारा कोई साथी इसे देखेगा।`)}
        </span>
      )}
      <a href={`/${lang}/appeal`}>{t("Appeal this decision", "इस फ़ैसले पर अपील करें")}</a>
    </p>
  );
}
