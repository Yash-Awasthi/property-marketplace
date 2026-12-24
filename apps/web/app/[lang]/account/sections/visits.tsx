"use client";

import { useState } from "react";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, statusName } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";

interface Visit {
  id: string;
  startsAt: string;
  status: string;
  conversationId: string;
  propertyId: string;
  typedAddress: string;
  otherName: string;
  reviewed: boolean;
}

export function Visits({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Visit[] }>("/me/visits");
  return (
    <>
      <h1>{t("Visits", "विज़िट")}</h1>
      <div className={ui.section}>
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && (
          <p>{t("No visits yet. Suggest a time in a chat.", "अभी कोई विज़िट नहीं। बातचीत में समय सुझाएँ।")}</p>
        )}
        <ul className={ui.items}>
          {data?.items.map((visit) => (
            <li key={visit.id}>
              <div className={`${ui.row} ${ui.between}`}>
                <strong>{dayTime(visit.startsAt, lang)}</strong>
                <Badge tone={toneOf(visit.status)}>{statusName(lang, visit.status)}</Badge>
              </div>
              <p>
                {visit.otherName}, <a href={`/${lang}/property/${visit.propertyId}`}>{visit.typedAddress}</a>
              </p>
              <a href={`/${lang}/account/messages/${visit.conversationId}`}>{t("Open the chat", "बातचीत खोलें")}</a>
              {visit.status === "completed" && !visit.reviewed && <Review lang={lang} visit={visit} onSent={reload} />}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function Review({ lang, visit, onSent }: { lang: Language; visit: Visit; onSent: () => void }) {
  const t = pick(lang);
  const [rating, setRating] = useState("");
  const [body, setBody] = useState("");
  const { busy, error, run } = useAction();
  return (
    <details>
      <summary>{t("Write a review", "समीक्षा लिखें")}</summary>
      <form
        className={`${ui.stack} ${ui.section}`}
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await run(() =>
              api(`/visits/${visit.id}/review`, { method: "POST", body: { rating: Number(rating), body } }),
            )
          )
            onSent();
        }}
      >
        <Field label={t("Rating", "रेटिंग")}>
          {(field) => (
            <select {...field} required value={rating} onChange={(event) => setRating(event.target.value)}>
              <option value="">{t("Choose", "चुनें")}</option>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>
                  {t(`${value} of 5`, `5 में से ${value}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={t(`How was meeting ${visit.otherName}?`, `${visit.otherName} से मिलना कैसा रहा?`)}
          help={t("Everyone can read this.", "इसे सब पढ़ सकते हैं।")}
        >
          {(field) => (
            <textarea
              {...field}
              required
              minLength={10}
              maxLength={2000}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          )}
        </Field>
        <Problem error={error} lang={lang} />
        <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
          {t("Publish the review", "समीक्षा प्रकाशित करें")}
        </button>
      </form>
    </details>
  );
}
