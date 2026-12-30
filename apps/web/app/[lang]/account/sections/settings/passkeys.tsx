"use client";

import { Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { systemName } from "@/lib/device";
import { day } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

export function Passkeys({ lang }: { lang: Language }) {
  const t = pick(lang);
  const {
    data,
    error: fault,
    reload,
  } = useLoad<{ items: { id: string; name: string; createdAt: string }[] }>("/auth/passkeys");
  const { busy, error, run } = useAction();
  const add = () =>
    run(async () => {
      const { startRegistration } = await import("@simplewebauthn/browser");
      const optionsJSON = await api<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/auth/passkeys/new", {
        method: "POST",
        body: {},
      });
      const answer = await startRegistration({ optionsJSON }).catch(() => null);
      if (!answer) return;
      const name = systemName(navigator.userAgent) ?? "Browser";
      await api("/auth/passkeys", { method: "POST", body: { name, answer } });
      reload();
    });
  return (
    <section className={ui.section}>
      <h2>{t("Passkeys", "पासकी")}</h2>
      <p className={ui.lead}>
        {t(
          "Sign in with your fingerprint, face or screen lock. A false site cannot steal it.",
          "फ़िंगरप्रिंट, चेहरे या स्क्रीन लॉक से साइन इन करें। नकली साइट इसे चुरा नहीं सकती।",
        )}
      </p>
      {!data && <Waiting error={fault} lang={lang} retry={reload} />}
      <ul className={ui.items}>
        {data?.items.map((item) => (
          <li key={item.id}>
            <div className={`${ui.row} ${ui.between}`}>
              {item.name}, {day(item.createdAt, lang)}
              <button
                type="button"
                data-hold=""
                className={`${ui.button} ${ui.danger}`}
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api(`/auth/passkeys/${item.id}`, { method: "DELETE" });
                    reload();
                  })
                }
              >
                {t("Remove", "हटाएँ")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <Problem error={error} lang={lang} />
      <div>
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={add}>
          {t("Add a passkey", "पासकी जोड़ें")}
        </button>
      </div>
    </section>
  );
}
