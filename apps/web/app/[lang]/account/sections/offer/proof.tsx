"use client";

import { DocumentUpload } from "@/components/document-upload";
import { Badge, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import type { Me, OwnOffer } from "@/lib/types";

export function Proofs({
  lang,
  offer,
  me,
}: {
  lang: Language;
  offer: OwnOffer;
  me: { data: Me | null; reload: () => void };
}) {
  const t = pick(lang);
  const identity = me.data?.checks.find((check) => check.kind === "identity");
  const registration = { broker: "rera_agent", builder: "business" }[offer.sellerRole];
  return (
    <>
      <Proof
        lang={lang}
        kind="identity"
        paper="identity"
        state={identity?.result}
        help={t("Any government identity card. Aadhaar is not required.", "कोई भी सरकारी पहचान पत्र। आधार ज़रूरी नहीं।")}
        onDone={me.reload}
      />
      {registration && (
        <Proof
          lang={lang}
          kind={registration}
          paper={registration === "rera_agent" ? "rera_certificate" : "business_registration"}
          state={me.data?.checks.find((check) => check.kind === registration)?.result}
          help={t("The certificate with its number and end date.", "नंबर और अंतिम तारीख वाला प्रमाण पत्र।")}
          onDone={me.reload}
        />
      )}
    </>
  );
}

function Proof({
  lang,
  kind,
  paper,
  state,
  help,
  onDone,
}: {
  lang: Language;
  kind: string;
  paper: string;
  state?: string;
  help: string;
  onDone: () => void;
}) {
  const t = pick(lang);
  return (
    <div className={ui.stack}>
      <div className={ui.row}>
        <h3>{checkName(lang, kind)}</h3>
        {state && <Badge tone={toneOf(state)}>{statusName(lang, state)}</Badge>}
      </div>
      {state !== "passed" && (
        <DocumentUpload
          lang={lang}
          kind={paper}
          label={state === "pending" ? t("Send a different file", "दूसरी फ़ाइल भेजें") : t("Choose a file", "फ़ाइल चुनें")}
          help={help}
          onUploaded={async (documentId) => {
            await api("/me/verifications", { method: "POST", body: { kind, documentId } });
            onDone();
          }}
        />
      )}
    </div>
  );
}
