"use client";

import { Fragment, type ReactNode } from "react";
import type { Language } from "@/lib/site";
import { propertyPart } from "@/lib/staff-text";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import { Separate } from "../separate";
import { Facts, type Row } from "./complaints";
import { passFailChoices } from "./papers";

export function CorrectionRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const { apart, ...proposed } = row.proposed;
  return (
    <>
      <h2>{row.typedAddress}</h2>
      <Facts
        rows={[
          [t("Reason", "कारण"), row.reason],
          [propertyPart(lang, "apart"), apart && t(`${apart.metres} m away`, `${apart.metres} मीटर दूर`)],
          ...Object.entries(proposed).map(([key, value]): [string, ReactNode] => [
            propertyPart(lang, key),
            <Fragment key={key}>
              {String(row[key] ?? "")} → {typeof value === "object" ? JSON.stringify(value) : String(value)}
            </Fragment>,
          ]),
        ]}
      />
      {/* Offered before the decision, which cannot move the pin. */}
      {apart && <Separate lang={lang} offerId={apart.offerId} done={done} />}
      <Decide lang={lang} path={`/staff/corrections/${row.id}/decision`} done={done} choices={passFail} />
    </>
  );
}
