"use client";

import { DocumentUpload } from "@/components/document-upload";
import { Badge } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick } from "@/lib/text";
import type { CheckState, Me } from "@/lib/types";

const STATES: Record<CheckState, { en: string; hi: string; tone: "good" | "wait" | "bad" }> = {
  waiting: { en: "Waiting", hi: "बाकी", tone: "wait" },
  passed: { en: "Passed", hi: "सही", tone: "good" },
  ends_soon: { en: "Ends soon", hi: "जल्द समाप्त", tone: "wait" },
  ended: { en: "Ended", hi: "समाप्त", tone: "bad" },
  failed: { en: "Not passed", hi: "सही नहीं", tone: "bad" },
  revoked: { en: "Withdrawn", hi: "वापस लिया", tone: "bad" },
};

export function Identity({ lang, me, reload }: { lang: Language; me: Me; reload: () => void }) {
  const t = pick(lang);
  const state = me.checks.find((item) => item.kind === "identity")?.state;
  return (
    <section className={ui.section} id="identity">
      <h2>{t("Identity check", "पहचान की जाँच")}</h2>
      <p className={ui.lead}>
        {t(
          "Needed before calls, visits and selling. Any government identity card works, and Aadhaar is not required.",
          "कॉल, विज़िट और बेचने से पहले ज़रूरी। कोई भी सरकारी पहचान पत्र चलेगा, आधार ज़रूरी नहीं।",
        )}
      </p>
      {me.checks.length > 0 && (
        <ul className={ui.items}>
          {me.checks.map((item) => {
            const shown = item.state && STATES[item.state];
            return (
              <li key={item.kind}>
                <div className={`${ui.row} ${ui.between}`}>
                  <strong>{checkName(lang, item.kind)}</strong>
                  {shown && <Badge tone={shown.tone}>{t(shown.en, shown.hi)}</Badge>}
                </div>
                {item.expiresAt && (item.state === "passed" || item.state === "ends_soon") && (
                  <p className={ui.help}>
                    {t("Valid until", "मान्य तब तक")} {day(item.expiresAt, lang)}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {state === "ends_soon" && (
        <p>{t("Send your card again to renew the check.", "जाँच नई कराने के लिए अपना पहचान पत्र फिर भेजें।")}</p>
      )}
      {(state === "ended" || state === "revoked" || state === "failed") && (
        <p>{t("Send your card again.", "अपना पहचान पत्र फिर भेजें।")}</p>
      )}
      {state !== "passed" && state !== "waiting" && (
        <DocumentUpload
          lang={lang}
          kind="identity"
          label={t("Identity card", "पहचान पत्र")}
          onUploaded={async (documentId) => {
            await api("/me/verifications", { method: "POST", body: { kind: "identity", documentId } });
            reload();
          }}
        />
      )}
    </section>
  );
}
