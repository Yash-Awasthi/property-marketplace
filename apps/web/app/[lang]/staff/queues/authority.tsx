"use client";

import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import type { Language } from "@/lib/site";
import { checkName, pick, reasonText, roleName } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { Paper, passFailChoices } from "./papers";

export function AuthorityRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const consent = row.kind === "owner_consent";
  const { data } = useLoad<{ ownerTitlePassed: boolean | null }>(consent ? `/staff/authority/${row.id}` : null);
  const early = consent && data?.ownerTitlePassed === false;
  return (
    <>
      <h2>{checkName(lang, row.kind)}</h2>
      <Facts
        rows={[
          [t("Seller", "विक्रेता"), `${row.seller}, ${roleName(lang, row.sellerRole)}`],
          [t("Address", "पता"), row.typedAddress],
          [t("Khasra", "खसरा"), row.details?.identity?.khasra],
          [t("Registration number", "पंजीकरण संख्या"), row.reference],
          [t("Note", "टिप्पणी"), row.note && reasonText(lang, row.note)],
        ]}
      />
      <Paper key={row.documentId} lang={lang} id={row.documentId} />
      {early && (
        <p className={`${ui.note} ${ui.alarm}`}>
          {t(
            "The owner’s own ownership papers have not passed, so this consent cannot pass yet.",
            "मालिक के अपने मालिकाना कागज़ सही नहीं हुए हैं, इसलिए यह सहमति अभी सही नहीं हो सकती।",
          )}
        </p>
      )}
      <Decide
        lang={lang}
        path={`/staff/authority/${row.id}/decision`}
        done={done}
        choices={passFail.map((choice) => ({
          ...choice,
          disabled: early && choice.body.result === "passed",
          body: { ...choice.body, ...(row.documentId && { documentId: row.documentId }) },
        }))}
      />
    </>
  );
}
