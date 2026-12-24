"use client";

import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

export function ApprovalRow({ lang, row, done, myId }: { lang: Language; row: Row; done: () => void; myId: string }) {
  const t = pick(lang);
  return (
    <>
      <h2>{row.action}</h2>
      <Facts
        rows={[
          [t("Asked by", "किसने माँगा"), row.requester],
          [t("Reason", "कारण"), row.reason],
          [t("About", "किस बारे में"), `${row.subjectType} ${row.subjectId}`],
        ]}
      />
      {row.requestedBy === myId ? (
        <p>{t("You asked for this, so somebody else must approve.", "यह आपने माँगा है, इसलिए कोई और मंज़ूरी देगा।")}</p>
      ) : (
        <Decide
          lang={lang}
          path={`/staff/approvals/${row.id}`}
          done={done}
          reasonKey={null}
          choices={[
            { label: t("Approve", "मंज़ूर करें"), body: { decision: "approved" } },
            { label: t("Refuse", "मना करें"), body: { decision: "refused" }, danger: true },
          ]}
        />
      )}
    </>
  );
}
