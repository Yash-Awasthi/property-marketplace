"use client";

import { useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Field, Problem, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { checkName, pick, reasonText, statusName } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";

export function Authority({ lang, offer, reload }: { lang: Language; offer: OwnOffer; reload: () => void }) {
  const t = pick(lang);
  const [contact, setContact] = useState("");
  const [notTold, setNotTold] = useState(false);
  const { busy, error, run } = useAction();
  const kind = { owner: "title", builder: "rera_project", representative: "power_of_attorney" }[offer.sellerRole];
  const valid = offer.authority.filter((row) => !row.revokedAt);
  const add = (documentId: string) =>
    api(`/offers/${offer.id}/authority`, { method: "POST", body: { kind, documentId } }).then(reload);
  return (
    <div className={ui.stack}>
      <h3>{t("Right to offer", "बेचने या देने का अधिकार")}</h3>
      {notTold && (
        <p className={ui.note} role="status">
          {t(
            "Your request is saved, but we could not send the owner a message. Ask them to sign in with this contact and answer.",
            "आपका अनुरोध सहेजा गया है, पर मालिक को संदेश नहीं जा सका। उनसे कहें कि इसी नंबर या ईमेल से साइन इन करके जवाब दें।",
          )}
        </p>
      )}
      {valid.length > 0 && (
        <ul className={ui.items}>
          {valid.map((row) => (
            <li key={row.id}>
              <div className={ui.row}>
                {checkName(lang, row.kind)} <Badge tone={toneOf(row.result)}>{statusName(lang, row.result)}</Badge>
              </div>
              {row.note && <p>{reasonText(lang, row.note)}</p>}
            </li>
          ))}
        </ul>
      )}
      {!valid.some((row) => row.result !== "failed") &&
        (kind ? (
          <DocumentUpload
            lang={lang}
            kind={kind === "rera_project" ? "rera_certificate" : kind}
            label={checkName(lang, kind)}
            help={
              kind === "title"
                ? t(
                    "Registered deed, B-1 or a municipal tax receipt in your name.",
                    "आपके नाम की रजिस्ट्री, बी-1 या नगर निगम की कर रसीद।",
                  )
                : t("A clear copy of every page.", "हर पन्ने की साफ़ प्रति।")
            }
            onUploaded={add}
          />
        ) : (
          <form
            className={ui.stack}
            onSubmit={async (event) => {
              event.preventDefault();
              const made = await run(() =>
                api<{ ownerTold: boolean }>(`/offers/${offer.id}/authority`, {
                  method: "POST",
                  body: { kind: "owner_consent", ownerContact: contact },
                }),
              );
              if (!made) return;
              setNotTold(!made.ownerTold);
              reload();
            }}
          >
            <Field
              label={t("Owner’s mobile number or email", "मालिक का मोबाइल नंबर या ईमेल")}
              help={t(
                "We ask the owner directly. They can say no, or withdraw later.",
                "हम सीधे मालिक से पूछते हैं। वे मना कर सकते हैं या बाद में वापस ले सकते हैं।",
              )}
              fault={error?.fields.ownerContact}
            >
              {(field) => (
                <input
                  {...field}
                  className={ui.input}
                  required
                  value={contact}
                  onChange={(event) => setContact(event.target.value)}
                />
              )}
            </Field>
            {!error?.fields.ownerContact && <Problem error={error} lang={lang} />}
            <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
              {t("Ask the owner", "मालिक से पूछें")}
            </button>
          </form>
        ))}
    </div>
  );
}
