"use client";

import type { Language } from "@/lib/site";
import { checkName, pick, reasonText, roleName } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { Paper, passFailChoices } from "./papers";

export function AuthorityRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  return (
    <>
      <h2>{checkName(lang, row.kind)}</h2>
      <Facts
        rows={[
          [t("Seller", "विक्रेता"), `${row.seller}, ${roleName(lang, row.sellerRole)}`],
          [t("Address", "पता"), row.typedAddress],
          [t("Khasra", "खसरा"), row.details?.identity?.khasra],
          [t("Note", "टिप्पणी"), row.note && reasonText(lang, row.note)],
        ]}
      />
      <Paper lang={lang} id={row.documentId} />
      <Decide lang={lang} path={`/staff/authority/${row.id}/decision`} done={done} choices={passFail} />
    </>
  );
}
