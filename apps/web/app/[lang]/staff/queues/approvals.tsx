"use client";

import type { Language } from "@/lib/site";
import { subjectName } from "@/lib/staff-text";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

/** Bans and their end, roles and passkeys are decided by an administrator only. */
const ADMIN_ONLY = /^(account|role|passkey|order)\./;

const ACTIONS: Record<string, [en: string, hi: string]> = {
  "account.suspend": ["Ban a person", "किसी व्यक्ति पर रोक लगाएँ"],
  "account.restore": ["Lift a ban or restriction", "रोक या सीमा हटाएँ"],
  "order.lift": ["Lift a removal order", "हटाने का आदेश समाप्त करें"],
  "account.restrict": ["Restrict a person", "किसी व्यक्ति को सीमित करें"],
  "role.grant.support": ["Give the support role", "सहायता की भूमिका दें"],
  "role.grant.reviewer": ["Give the reviewer role", "जाँचकर्ता की भूमिका दें"],
  "role.grant.admin": ["Give the administrator role", "प्रशासक की भूमिका दें"],
  "role.revoke.support": ["Take the support role away", "सहायता की भूमिका हटाएँ"],
  "role.revoke.reviewer": ["Take the reviewer role away", "जाँचकर्ता की भूमिका हटाएँ"],
  "role.revoke.admin": ["Take the administrator role away", "प्रशासक की भूमिका हटाएँ"],
  "passkey.reset": ["Reset the passkeys of a staff member", "कर्मचारी की पासकी हटाएँ"],
  "property.merge": ["Join two properties", "दो संपत्तियाँ जोड़ें"],
  "property.unmerge": ["Take a joined property apart", "जोड़ी गई संपत्ति अलग करें"],
  "offer.separate": ["Give an offer its own property", "प्रस्ताव को उसकी अलग संपत्ति दें"],
};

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
      <h2>{ACTIONS[row.action] ? t(...ACTIONS[row.action]!) : row.action}</h2>
      <Facts
        rows={[
          [t("Asked by", "किसने माँगा"), row.requester],
          [t("Reason", "कारण"), row.reason],
          [t("About", "किस बारे में"), `${subjectName(lang, row.subjectType)} ${row.subjectId}`],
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
