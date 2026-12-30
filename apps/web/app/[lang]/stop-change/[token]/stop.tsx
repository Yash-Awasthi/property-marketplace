"use client";

import { useState } from "react";
import { Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

/** Only a press of the button stops the change: programs that preview links open the page too. */
export function StopChange({ lang, token }: { lang: Language; token: string }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [stopped, setStopped] = useState(false);
  const stop = async () => {
    const done = await run(async () => {
      await api("/contact-changes/stop", { method: "POST", body: { token } });
      return true;
    });
    if (done) setStopped(true);
  };
  if (stopped) {
    return (
      <>
        <h1>{t("The change is stopped", "बदलाव रोक दिया गया")}</h1>
        <p className={ui.lead} role="status">
          {t(
            "Your contacts stay as they were, and the account is signed out everywhere. Sign in again and check your settings.",
            "आपके संपर्क पहले जैसे हैं, और खाता हर जगह से साइन आउट हो गया है। दोबारा साइन इन करें और अपनी सेटिंग देखें।",
          )}
        </p>
        <a className={ui.button} href={`/${lang}/sign-in`}>
          {t("Sign in", "साइन इन करें")}
        </a>
      </>
    );
  }
  return (
    <>
      <h1>{t("Stop a change of contact", "संपर्क का बदलाव रोकें")}</h1>
      <p className={ui.lead}>
        {t(
          "Someone asked to change the mobile number or email of your account. If it was not you, stop it here. This also signs the account out everywhere.",
          "किसी ने आपके खाते का मोबाइल नंबर या ईमेल बदलने को कहा है। अगर वह आप नहीं थे, तो यहाँ रोकें। इससे खाता हर जगह से साइन आउट भी हो जाएगा।",
        )}
      </p>
      {error?.code === "NOT_FOUND" ? (
        <p role="alert">
          {t(
            "This link no longer works. The change was already stopped, or it has taken effect.",
            "यह लिंक अब काम नहीं करता। बदलाव पहले ही रोक दिया गया, या लागू हो चुका है।",
          )}
        </p>
      ) : (
        <>
          <Problem error={error} lang={lang} />
          <div style={{ marginTop: 22 }}>
            <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy} onClick={stop}>
              {t("Stop the change", "बदलाव रोकें")}
            </button>
          </div>
        </>
      )}
    </>
  );
}
