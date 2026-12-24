"use client";

import type { Language } from "@/lib/site";
import { checkName, pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { Paper, passFailChoices } from "./papers";
import { useInputs } from "./visits";

export function IdentityRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const { extra, input } = useInputs();
  return (
    <>
      <h2>{checkName(lang, row.kind)}</h2>
      <Facts
        rows={[
          [t("Name on the account", "खाते का नाम"), row.name],
          [t("Number given", "दिया गया नंबर"), row.reference],
        ]}
      />
      <Paper lang={lang} id={row.documentId} />
      {row.kind !== "identity" && input("expiresOn", t("Ends on", "अंतिम तारीख"), "date")}
      <Decide
        lang={lang}
        path={`/staff/verifications/${row.id}/decision`}
        done={done}
        choices={passFail.map((choice) => ({
          ...choice,
          body: { ...choice.body, ...(extra.expiresOn && { expiresOn: extra.expiresOn }) },
        }))}
      />
    </>
  );
}
