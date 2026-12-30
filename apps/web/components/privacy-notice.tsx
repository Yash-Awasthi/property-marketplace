"use client";

import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import { signOut } from "@/lib/push";
import type { Language } from "@/lib/site";
import type { Me } from "@/lib/types";
import { Problem } from "./forms";
import ui from "./ui.module.css";
import { useAction, useLoad } from "./use";

/** The notice has changed since this person read it. They agree or leave. */
export function PrivacyNotice({ lang, agreed, left }: { lang: Language; agreed: () => void; left: () => void }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const agree = () =>
    run(async () => {
      await api("/me/consents", { method: "POST", body: { purpose: "service", given: true } });
      agreed();
    });
  const leave = () =>
    run(async () => {
      await signOut();
      left();
    });
  return (
    <div className={`${ui.stack} ${ui.section}`}>
      <p>
        {t("Our privacy notice has changed. Please read it:", "हमारी निजता सूचना बदल गई है। कृपया पढ़ें:")}{" "}
        <a href={`/${lang}/legal/privacy`} target="_blank" rel="noopener">
          {t("privacy notice", "निजता सूचना")}
        </a>
        .
      </p>
      <Problem error={error} lang={lang} />
      <button type="button" className={ui.button} disabled={busy} onClick={agree}>
        {t("I have read it and agree", "मैंने पढ़ लिया और सहमत हूँ")}
      </button>
      <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={leave}>
        {t("Sign out", "साइन आउट")}
      </button>
    </div>
  );
}

/** Around a signed-in page. A changed notice is answered before going on. */
export function NoticeFirst({ lang, children }: { lang: Language; children: ReactNode }) {
  const t = pick(lang);
  const { data, reload } = useLoad<Me>("/me");
  if (!data?.noticeNeeded) return children;
  return (
    <>
      <h1>{t("Our privacy notice", "हमारी निजता सूचना")}</h1>
      <PrivacyNotice lang={lang} agreed={reload} left={() => location.assign(`/${lang}`)} />
      <p className={ui.help}>
        {t("You do not have to agree to", "इनके लिए सहमत होना ज़रूरी नहीं:")}{" "}
        <a href={`/${lang}/account/settings`}>
          {t("get a copy of your data or delete your account", "अपने डेटा की प्रति लेना या खाता मिटाना")}
        </a>
        .
      </p>
    </>
  );
}
