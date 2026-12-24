"use client";

import { useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Field, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import type { CheckState, Me } from "@/lib/types";
import type { SellerOffer } from "./why";

/** A new paper can be sent this long before a check ends. */
const RENEW_DAYS = 30;

type Check = Me["checks"][number];

export function stateOfCheck(check: Check | undefined): CheckState | null {
  if (!check) return null;
  if (check.state) return check.state;
  if (check.result === "pending") return "waiting";
  if (check.result === "expired") return "ended";
  if (check.result !== "passed") return check.result === "revoked" ? "revoked" : "failed";
  const left = check.expiresAt ? new Date(check.expiresAt).getTime() - Date.now() : Number.POSITIVE_INFINITY;
  if (left <= 0) return "ended";
  return left <= RENEW_DAYS * 86_400_000 ? "ends_soon" : "passed";
}

export function Proofs({
  lang,
  offer,
  me,
  onSent,
}: {
  lang: Language;
  offer: SellerOffer;
  me: Me | null;
  onSent: () => void;
}) {
  const t = pick(lang);
  const found = (kind: string) => me?.checks.find((check) => check.kind === kind);
  const number = offer.details.identity?.reraNumber;
  const certificate = t("The certificate with its number and end date.", "नंबर और अंतिम तारीख वाला प्रमाण पत्र।");
  return (
    <>
      <Proof
        lang={lang}
        kind="identity"
        paper="identity"
        check={found("identity")}
        help={t(
          "Any government identity card is just as good: voter card, PAN, driving licence or passport. If you use Aadhaar, it must be masked. To get a masked copy, download your e-Aadhaar from the UIDAI website and choose Masked Aadhaar.",
          "कोई भी सरकारी पहचान पत्र उतना ही अच्छा है: वोटर कार्ड, पैन, ड्राइविंग लाइसेंस या पासपोर्ट। आधार भेजें तो वह मास्क किया हुआ होना चाहिए। मास्क की हुई प्रति के लिए UIDAI की वेबसाइट से ई-आधार डाउनलोड करें और Masked Aadhaar चुनें।",
        )}
        onSent={onSent}
      />
      {offer.sellerRole === "broker" && (
        <Proof
          lang={lang}
          kind="rera_agent"
          paper="rera_certificate"
          check={found("rera_agent")}
          help={certificate}
          number=""
          onSent={onSent}
        />
      )}
      {offer.sellerRole === "builder" && (
        <Proof
          lang={lang}
          kind="business"
          paper="business_registration"
          check={found("business")}
          help={certificate}
          onSent={onSent}
        />
      )}
      {offer.sellerRole === "builder" && offer.type === "project" && (number || !offer.details.noReraReason) && (
        <Proof
          lang={lang}
          kind="rera_project"
          paper="rera_certificate"
          check={found("rera_project")}
          help={certificate}
          number={number ?? ""}
          onSent={onSent}
        />
      )}
    </>
  );
}

function Proof({
  lang,
  kind,
  paper,
  check,
  help,
  number,
  onSent,
}: {
  lang: Language;
  kind: string;
  paper: string;
  check: Check | undefined;
  help: string;
  /** Given for a registration that needs its number. */
  number?: string;
  onSent: () => void;
}) {
  const t = pick(lang);
  const [reference, setReference] = useState(number ?? "");
  const state = stateOfCheck(check);
  const until = check?.expiresAt ? day(check.expiresAt, lang) : "";
  return (
    <div className={ui.stack}>
      <div className={ui.row}>
        <h3>{checkName(lang, kind)}</h3>
        {state && (
          <Badge tone={toneOf(state === "ends_soon" ? "pending" : state === "ended" ? "failed" : check!.result)}>
            {state === "ended" ? statusName(lang, "ended") : statusName(lang, check!.result)}
          </Badge>
        )}
      </div>
      {state === "passed" && until && (
        <p className={ui.help}>
          {t("Valid until", "मान्य तब तक")} {until}
        </p>
      )}
      {state === "ends_soon" && (
        <p className={ui.note}>
          {t(
            `This check ends on ${until}. Send a new paper now, so that your offer stays public.`,
            `यह जाँच ${until} को खत्म होगी। अभी नया कागज़ भेजें, ताकि आपका प्रस्ताव दिखता रहे।`,
          )}
        </p>
      )}
      {state === "ended" && (
        <p className={`${ui.note} ${ui.alarm}`}>
          {t("This check has ended. Send a new paper.", "यह जाँच खत्म हो गई है। नया कागज़ भेजें।")}
        </p>
      )}
      {state !== "passed" && number !== undefined && (
        <Field
          label={t("RERA registration number", "रेरा पंजीकरण नंबर")}
          help={t("Write the number first, then choose the file.", "पहले नंबर लिखें, फिर फ़ाइल चुनें।")}
        >
          {(field) => (
            <input
              {...field}
              className={ui.input}
              maxLength={60}
              autoComplete="off"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          )}
        </Field>
      )}
      {state !== "passed" && (number === undefined || reference.trim()) && (
        <DocumentUpload
          lang={lang}
          kind={paper}
          label={
            state === "waiting"
              ? t("Send a different file", "दूसरी फ़ाइल भेजें")
              : kind === "identity"
                ? t("Choose a file", "फ़ाइल चुनें")
                : checkName(lang, kind)
          }
          help={help}
          onUploaded={async (documentId) => {
            await api("/me/verifications", {
              method: "POST",
              body: { kind, documentId, ...(number !== undefined && { reference: reference.trim() }) },
            });
            onSent();
          }}
        />
      )}
    </div>
  );
}
