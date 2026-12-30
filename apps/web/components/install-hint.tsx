"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import { allowPush, isApplePhone, isInstalled, pushState } from "@/lib/push";
import type { Language } from "@/lib/site";
import { INSTALL_LATER } from "@/lib/useful";
import styles from "./install-hint.module.css";
import ui from "./ui.module.css";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

interface Props {
  lang: Language;
  /** What the browser gave to install the site with. */
  offered: InstallEvent | null;
  close: () => void;
}

/** Offers the home screen and notices. src/page.ts says when. */
export function InstallHint({ lang, offered, close: closed }: Props) {
  const t = pick(lang);
  const [prompt, setPrompt] = useState(offered);
  const [open, setOpen] = useState(false);
  const [apple, setApple] = useState(false);
  const [pushKey, setPushKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const features = api<{ pushKey: string | null }>("/features").catch(() => null);
    void Promise.all([pushState(), features]).then(([state, given]) => {
      setPushKey(state === "off" ? (given?.pushKey ?? null) : null);
      setApple(isApplePhone() && !isInstalled());
      setOpen(true);
    });
  }, []);

  if (!open || !(prompt || apple || pushKey)) return null;
  const close = () => {
    try {
      localStorage.setItem(INSTALL_LATER, String(Date.now()));
    } catch {}
    closed();
  };
  const install = async () => {
    await prompt!.prompt();
    const { outcome } = await prompt!.userChoice;
    setPrompt(null);
    if (outcome !== "accepted" || !pushKey) close();
  };
  const notices = async () => {
    setBusy(true);
    await allowPush(pushKey!).catch(() => {});
    setBusy(false);
    setPushKey(null);
    if (!prompt && !apple) close();
  };
  return (
    <aside className={styles.hint} aria-label={t("Hear about it on your phone", "अपने फ़ोन पर खबर पाएँ")}>
      <strong>{t("Hear about it on your phone", "अपने फ़ोन पर खबर पाएँ")}</strong>
      {apple ? (
        <p>
          {t(
            "On an iPhone, tap Share, then Add to Home Screen. Open the site from there and allow notices in your account settings.",
            "iPhone पर शेयर दबाएँ, फिर “होम स्क्रीन में जोड़ें” चुनें। वहाँ से साइट खोलें और खाते की सेटिंग में सूचनाएँ आने दें।",
          )}
        </p>
      ) : (
        <p>
          {t(
            "We can tell you at once when something new fits, also while the site is closed.",
            "कुछ नया मिलते ही हम आपको बता सकते हैं, साइट बंद होने पर भी।",
          )}
        </p>
      )}
      <div className={ui.row}>
        {pushKey && (
          <button type="button" className={ui.button} disabled={busy} onClick={notices}>
            {t("Allow notices", "सूचनाएँ आने दें")}
          </button>
        )}
        {prompt && (
          <button type="button" className={`${ui.button} ${pushKey ? ui.quiet : ""}`} onClick={install}>
            {t("Put on the home screen", "होम स्क्रीन पर रखें")}
          </button>
        )}
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={close}>
          {t("Not now", "अभी नहीं")}
        </button>
      </div>
    </aside>
  );
}
