"use client";

import { Fragment, type ReactNode } from "react";
import type { Language } from "@/lib/site";
import { propertyPart } from "@/lib/staff-text";
import { pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { passFailChoices } from "./papers";

export function CorrectionRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  return (
    <>
      <h2>{row.typedAddress}</h2>
      <Facts
        rows={[
          [t("Reason", "कारण"), row.reason],
          ...Object.entries(row.proposed).map(([key, value]): [string, ReactNode] => [
            propertyPart(lang, key),
            <Fragment key={key}>
              {String(row[key] ?? "")} → {typeof value === "object" ? JSON.stringify(value) : String(value)}
            </Fragment>,
          ]),
        ]}
      />
      <Decide lang={lang} path={`/staff/corrections/${row.id}/decision`} done={done} choices={passFail} />
    </>
  );
}
