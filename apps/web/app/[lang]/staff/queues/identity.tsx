"use client";

import { useState } from "react";
import { Field } from "@/components/forms";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { checkName, pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { Paper, passFailChoices } from "./papers";

/** As long as the server lets a check hold. A registration ends on its own day. */
const MONTHS: Record<string, number> = { identity: 24, business: 12 };

/** The last day a pass may hold, counted in India. */
function lastDay(months: number): string {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [year, month, date] = today.split("-").map(Number) as [number, number, number];
  const inMonth = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, inMonth))).toISOString().slice(0, 10);
}

export function IdentityRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const months = MONTHS[row.kind];
  const most = months ? lastDay(months) : undefined;
  const [expiresOn, setExpiresOn] = useState(most ?? "");
  return (
    <>
      <h2>{checkName(lang, row.kind)}</h2>
      <Facts
        rows={[
          [t("Name on the account", "खाते का नाम"), row.name],
          [t("Number given", "दिया गया नंबर"), row.reference],
        ]}
      />
      <Paper key={row.documentId} lang={lang} id={row.documentId} />
      <Field
        label={t("Ends on", "अंतिम तारीख")}
        help={
          most
            ? t(
                "A pass ends on this day. You may choose an earlier one.",
                "जाँच इस दिन खत्म होगी। आप पहले की तारीख चुन सकते हैं।",
              )
            : t("The day the registration ends, as written on it", "पंजीकरण पर लिखी खत्म होने की तारीख")
        }
      >
        {(field) => (
          <input
            {...field}
            className={ui.input}
            type="date"
            max={most}
            value={expiresOn}
            onChange={(event) => setExpiresOn(event.target.value)}
          />
        )}
      </Field>
      <Decide
        lang={lang}
        path={`/staff/verifications/${row.id}/decision`}
        done={done}
        choices={passFail.map((choice) => ({
          ...choice,
          body: {
            ...choice.body,
            ...(row.documentId && { documentId: row.documentId }),
            ...(choice.body.result === "passed" && expiresOn && { expiresOn }),
          },
        }))}
      />
    </>
  );
}
