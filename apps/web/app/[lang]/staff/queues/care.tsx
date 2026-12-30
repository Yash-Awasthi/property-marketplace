"use client";

import { useState } from "react";
import { Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { careTopic, categoryName, pick } from "@/lib/text";
import { Decide } from "../decide";
import { Facts, type Row } from "./complaints";

/** What a question can turn out to be. */
const REPORTS = [
  "fraud",
  "harassment",
  "fake_listing",
  "wrong_details",
  "discrimination",
  "privacy",
  "service",
  "other",
];

/** A question to customer care, or a call that an owner asked for. */
export function CareRow({ lang, row, myId, done }: { lang: Language; row: Row; myId: string; done: () => void }) {
  const t = pick(lang);
  const call = row.kind === "call";
  return (
    <>
      <h2>
        {row.number}, {row.subject}
      </h2>
      <Facts
        rows={[
          [t("From", "किससे"), row.name],
          [t("About", "किस बारे में"), careTopic(lang, row.topic)],
          [t("Call at", "कॉल का समय"), row.callAt && dayTime(row.callAt, lang)],
        ]}
      />
      {call ? (
        <Call lang={lang} row={row} mine={row.claimedBy === myId} done={done} />
      ) : (
        <Answer lang={lang} row={row} done={done} />
      )}
      <ToReport lang={lang} row={row} done={done} />
    </>
  );
}

function Answer({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ messages: { id: string; body: string; fromStaff: boolean }[] }>(
    `/staff/care/${row.id}`,
  );
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <>
      <ul>
        {data.messages.map((message) => (
          <li key={message.id}>
            <strong>{message.fromStaff ? t("We", "हम") : row.name}:</strong> {message.body}
          </li>
        ))}
      </ul>
      <Decide
        lang={lang}
        path={`/staff/care/${row.id}/answer`}
        done={done}
        reasonKey="body"
        reasonLabel={t("Your answer. The person reads it.", "आपका जवाब। व्यक्ति इसे पढ़ेगा।")}
        choices={[
          { label: t("Answer", "जवाब दें"), body: {} },
          { label: t("Answer and close", "जवाब दें और बंद करें"), body: { close: true } },
        ]}
      />
    </>
  );
}

function Call({ lang, row, mine, done }: { lang: Language; row: Row; mine: boolean; done: () => void }) {
  const t = pick(lang);
  const [phone, setPhone] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const look = () =>
    run(async () => {
      setPhone((await api<{ phone: string }>(`/staff/care/${row.id}/number`, { method: "POST", body: {} })).phone);
    });
  if (!mine) {
    return <p>{t("Take this case to see the number.", "नंबर देखने के लिए यह मामला लें।")}</p>;
  }
  return (
    <>
      <Problem error={error} lang={lang} />
      {phone === null ? (
        <div>
          <button type="button" className={ui.button} disabled={busy} onClick={look}>
            {t("Show the number", "नंबर दिखाएँ")}
          </button>
          <p className={ui.help}>{t("Each look is recorded.", "हर बार देखना दर्ज होता है।")}</p>
        </div>
      ) : (
        <>
          <p>
            <a href={`tel:${phone}`}>{phone}</a>
          </p>
          <Decide
            lang={lang}
            path={`/staff/care/${row.id}/called`}
            done={done}
            reasonLabel={t("What was said, for staff", "क्या बात हुई, कर्मचारियों के लिए")}
            choices={[
              { label: t("We talked", "बात हुई"), body: { reached: true } },
              { label: t("No answer", "जवाब नहीं मिला"), body: { reached: false } },
            ]}
          />
        </>
      )}
    </>
  );
}

function ToReport({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const [category, setCategory] = useState("fraud");
  return (
    <details>
      <summary>{t("This is a complaint about somebody", "यह किसी के बारे में शिकायत है")}</summary>
      <Field label={t("Kind of report", "शिकायत का प्रकार")}>
        {(field) => (
          <select {...field} value={category} onChange={(event) => setCategory(event.target.value)}>
            {REPORTS.map((key) => (
              <option key={key} value={key}>
                {categoryName(lang, key)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Decide
        lang={lang}
        path={`/staff/care/${row.id}/report`}
        done={done}
        choices={[{ label: t("Move it to the reports", "शिकायतों में भेजें"), body: { category } }]}
      />
    </details>
  );
}
