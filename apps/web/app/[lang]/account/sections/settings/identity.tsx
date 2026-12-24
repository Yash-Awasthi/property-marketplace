"use client";

import { DocumentUpload } from "@/components/document-upload";
import { Badge, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import type { Me } from "@/lib/types";

export function Identity({ lang, me, reload }: { lang: Language; me: Me; reload: () => void }) {
  const t = pick(lang);
  const check = me.checks.find((item) => item.kind === "identity");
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
          {me.checks.map((item) => (
            <li key={item.kind}>
              <div className={`${ui.row} ${ui.between}`}>
                <strong>{checkName(lang, item.kind)}</strong>
                <Badge tone={toneOf(item.result)}>{statusName(lang, item.result)}</Badge>
              </div>
              {item.expiresAt && (
                <p className={ui.help}>
                  {t("Valid until", "मान्य तब तक")} {day(item.expiresAt, lang)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {check?.result !== "passed" && check?.result !== "pending" && (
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
