"use client";

import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

/** Bans and their end, roles and passkeys are decided by an administrator only. */
const ADMIN_ONLY = /^(account|role|passkey)\./;

export function ApprovalRow({
  lang,
  row,
  done,
  myId,
  admin,
}: {
  lang: Language;
  row: Row;
  done: () => void;
  myId: string;
  admin: boolean;
}) {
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
      ) : !admin && ADMIN_ONLY.test(row.action) ? (
        <p>{t("An administrator decides this.", "यह फ़ैसला प्रशासक लेंगे।")}</p>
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
