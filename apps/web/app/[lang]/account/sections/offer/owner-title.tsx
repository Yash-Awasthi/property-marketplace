"use client";

import { DocumentUpload } from "@/components/document-upload";
import { Badge, toneOf } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, statusName } from "@/lib/text";
import { why } from "./why";

/** For an owner who said yes to a broker: the yes counts only when their own title paper has passed. */
export function OwnerTitle({
  lang,
  request,
  reload,
}: {
  lang: Language;
  /** One item of /me/consent-requests that this person said yes to. */
  request: { id: string; endsAt: string | null; title: { result: string; note: string | null } | null };
  reload: () => void;
}) {
  const t = pick(lang);
  const { title } = request;
  return (
    <div className={ui.stack}>
      {title ? (
        <>
          <div className={ui.row}>
            {t("Your ownership paper", "आपका मालिकाना कागज़")}{" "}
            <Badge tone={toneOf(title.result)}>{statusName(lang, title.result)}</Badge>
          </div>
          {title.note && <p>{why(lang, title.note)}</p>}
        </>
      ) : (
        <p>
          {t(
            "Send your own ownership paper. The broker cannot open it.",
            "अपना मालिकाना कागज़ भेजें। ब्रोकर इसे नहीं खोल सकता।",
          )}
          {request.endsAt &&
            t(` The request ends on ${day(request.endsAt, lang)}.`, ` अनुरोध ${day(request.endsAt, lang)} को खत्म होगा।`)}
        </p>
      )}
      {title?.result !== "passed" && (
        <DocumentUpload
          lang={lang}
          kind="title"
          label={t("Ownership paper", "मालिकाना कागज़")}
          help={t(
            "Registered deed, B-1 or a municipal tax receipt in your name.",
            "आपके नाम की रजिस्ट्री, बी-1 या नगर निगम की कर रसीद।",
          )}
          onUploaded={async (documentId) => {
            await api(`/me/consent-requests/${request.id}/title`, { method: "POST", body: { documentId } });
            reload();
          }}
        />
      )}
    </div>
  );
}
