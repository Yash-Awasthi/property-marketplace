"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { allowPush, isApplePhone, isInstalled, pushState } from "@/lib/push";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "./install-hint.module.css";
import ui from "./ui.module.css";

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

const DONE = "useful-act";
const LATER = "install-later";
const DAYS = 60;

/** Say this after something the person will want to hear about, such as a saved search. */
export const usefulAct = () => dispatchEvent(new Event(DONE));

const waits = () => {
  try {
    return Date.now() - Number(localStorage.getItem(LATER)) < DAYS * 86_400_000;
  } catch {
    return true;
  }
};

/** Nobody is asked on arrival. After a useful act this offers the home screen and notices, once in a while. */
export function InstallHint({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [apple, setApple] = useState(false);
  const [pushKey, setPushKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isInstalled()) navigator.serviceWorker?.register("/sw.js").catch(() => {});
    const offered = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallEvent);
    };
    const useful = async () => {
      if (waits()) return;
      const [state, features] = await Promise.all([
        pushState(),
        api<{ pushKey: string | null }>("/features").catch(() => null),
      ]);
      setPushKey(state === "off" ? (features?.pushKey ?? null) : null);
      setApple(isApplePhone() && !isInstalled());
      setOpen(true);
    };
    addEventListener("beforeinstallprompt", offered);
    addEventListener(DONE, useful);
    return () => {
      removeEventListener("beforeinstallprompt", offered);
      removeEventListener(DONE, useful);
    };
  }, []);

  if (!open || !(prompt || apple || pushKey)) return null;
  const close = () => {
    setOpen(false);
    try {
      localStorage.setItem(LATER, String(Date.now()));
    } catch {}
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
            "iPhone पर शेयर दबाएँ, फिर होम स्क्रीन में जोड़ें चुनें। वहाँ से साइट खोलें और खाते की सेटिंग में सूचनाएँ आने दें।",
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
