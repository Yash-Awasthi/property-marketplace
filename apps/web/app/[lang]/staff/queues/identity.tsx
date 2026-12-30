"use client";

import { useState } from "react";
import { Badge, Field } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { When } from "@/components/when";
import { day, dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { Paper, passFailChoices } from "./papers";

/** As long as the server lets a check hold. A registration ends on its own day. */
const MONTHS: Record<string, number> = { identity: 24, business: 12 };

const LEVELS: Record<string, [string, string]> = {
  unclear: ["Unclear", "साफ़ नहीं"],
  risky: ["Risky: two people decide", "जोखिम वाला: दो लोग तय करेंगे"],
};

/** The reasons the server gives for not passing a case by itself. */
const WHY: Record<string, [string, string]> = {
  shared_reference: ["The same identity is on another account", "यही पहचान किसी दूसरे खाते पर भी है"],
  recent_refusal: ["A check was refused a short time ago", "हाल ही में एक जाँच मना हुई थी"],
  complaint: ["There is an open report about this person", "इस व्यक्ति पर एक खुली शिकायत है"],
  name_far: ["The name on the card is very different", "कार्ड का नाम बहुत अलग है"],
  name_unclear: ["The name on the card may be another one", "कार्ड का नाम शायद किसी और का है"],
  name_missing: ["The identity company gave no name", "पहचान कंपनी ने नाम नहीं बताया"],
  supplier_refused: ["The identity company did not pass it", "पहचान कंपनी ने इसे सही नहीं माना"],
  supplier_unsure: ["The identity company was not sure", "पहचान कंपनी को पक्का नहीं था"],
  supplier_risky: ["The identity company marked it as risky", "पहचान कंपनी ने इसे जोखिम वाला बताया"],
};

/** The last day a pass may hold, counted in India. */
function lastDay(months: number): string {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [year, month, date] = today.split("-").map(Number) as [number, number, number];
  const inMonth = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, inMonth))).toISOString().slice(0, 10);
}

export function IdentityRow({ lang, row, myId, done }: { lang: Language; row: Row; myId: string; done: () => void }) {
  const t = pick(lang);
  const passFail = passFailChoices(t);
  const months = MONTHS[row.kind];
  const most = months ? lastDay(months) : undefined;
  const [expiresOn, setExpiresOn] = useState(most ?? "");
  const level = LEVELS[row.level];
  const why = String(row.why ?? "")
    .split(",")
    .flatMap((code) => (WHY[code] ? [t(...WHY[code])] : []));
  const { register } = row;
  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <h2>{checkName(lang, row.kind)}</h2>
        {level && <Badge tone={row.level === "risky" ? "bad" : "wait"}>{t(...level)}</Badge>}
      </div>
      <Facts
        rows={[
          [t("Name on the account", "खाते का नाम"), row.name],
          [t("Number given", "दिया गया नंबर"), row.reference],
          [t("Why a person checks", "व्यक्ति क्यों जाँचे"), why],
          [
            t("In the register", "रजिस्टर में"),
            register &&
              [
                register.found ? (register.holder ?? t("Found", "मिला")) : t("Not found", "नहीं मिला"),
                register.validTo && `${t("valid until", "कब तक मान्य")} ${day(register.validTo, lang)}`,
                `${t("seen", "देखा गया")} ${day(register.lookedAt, lang)}`,
              ].filter((line) => line !== undefined && line !== null && line !== ""),
          ],
        ]}
      />
      {row.firstBy && (
        <p>
          {row.firstBy === myId
            ? t("You passed it. Another person has to look too.", "आपने इसे सही माना। एक और व्यक्ति को भी देखना होगा।")
            : t("One person passed it. Yours is the second look.", "एक व्यक्ति ने इसे सही माना है। यह दूसरी जाँच है।")}
        </p>
      )}
      <Paper key={row.documentId} lang={lang} id={row.documentId} refused={done} />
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
          <When
            lang={lang}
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

/** A registration whose last look is long ago. The listings stay public meanwhile. */
export function RegistrationRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  return (
    <>
      <h2>
        {checkName(lang, row.kind)}: {row.reference}
      </h2>
      <p>
        {t(
          "Look the number up in the register of the state. A state can withdraw a registration before its last day.",
          "यह नंबर राज्य के रजिस्टर में देखें। राज्य आखिरी तारीख से पहले भी पंजीकरण वापस ले सकता है।",
        )}
      </p>
      <Facts
        rows={[
          [t("Name on the account", "खाते का नाम"), row.name],
          [t("Office", "दफ़्तर"), row.office],
          [t("Last looked at", "पिछली जाँच"), day(row.since, lang)],
          [t("Valid until", "कब तक मान्य"), row.expiresAt && day(row.expiresAt, lang)],
        ]}
      />
      <Decide
        lang={lang}
        path={`/staff/registrations/${row.id}/decision`}
        done={done}
        choices={[
          { label: t("It still holds", "अब भी मान्य है"), body: { result: "passed" } },
          { label: t("No longer: withdraw it", "अब मान्य नहीं: वापस लें"), body: { result: "failed" }, danger: true },
        ]}
      />
    </>
  );
}

/** A pass that no person saw, looked at afterwards. The seller does not wait for it. */
export function SampleRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  return (
    <>
      <h2>{t("Passed without a person", "बिना किसी व्यक्ति के सही माना गया")}</h2>
      <Facts
        rows={[
          [t("Name on the account", "खाते का नाम"), row.name],
          [t("Reference at the identity company", "पहचान कंपनी का संदर्भ"), row.supplierReference],
          [t("Passed on", "कब सही माना"), dayTime(row.since, lang)],
        ]}
      />
      <Decide
        lang={lang}
        path={`/staff/identity-samples/${row.id}/decision`}
        done={done}
        choices={[
          { label: t("The pass holds", "फ़ैसला सही है"), body: { result: "passed" } },
          { label: t("Wrong: withdraw it", "गलत है: वापस लें"), body: { result: "failed" }, danger: true },
        ]}
      />
    </>
  );
}
