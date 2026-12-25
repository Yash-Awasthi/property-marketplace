"use client";

import { useState } from "react";
import { type ComplaintReply, ComplaintView, ReportAdditions } from "@/components/complaint";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import { categoryName, pick, statusName } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";
import { useShown } from "./more";

export function Reports({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: ComplaintReply[] }>("/me/complaints");
  const { shown, more } = useShown(lang, data?.items);
  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <h1>{t("Reports", "शिकायतें")}</h1>
        <a className={`${ui.button} ${ui.quiet}`} href={`/${lang}/report`}>
          {t("Report a problem", "शिकायत करें")}
        </a>
      </div>
      <div className={ui.section}>
        {!data && <Waiting error={error} lang={lang} retry={reload} />}
        {data?.items.length === 0 && <p>{t("You have not reported anything.", "आपने कोई शिकायत नहीं की।")}</p>}
        <ul className={ui.items}>
          {shown.map((item) => (
            <li key={item.number}>
              <div className={`${ui.row} ${ui.between}`}>
                <a href={`/${lang}/account/reports/${item.number}`}>
                  <strong>
                    {item.number}, {categoryName(lang, item.category)}
                  </strong>
                </a>
                <Badge tone={item.outcome ? toneOf(item.outcome) : "wait"}>
                  {item.outcome ? statusName(lang, item.outcome) : t("Open", "जारी")}
                </Badge>
              </div>
              {!item.outcome && (
                <p className={ui.help}>
                  {t("Decision by", "फ़ैसला इस तारीख तक")} {dayTime(item.resolveBy, lang)}
                </p>
              )}
            </li>
          ))}
        </ul>
        {more}
      </div>
    </>
  );
}

export function OneReport({ lang, id }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<ComplaintReply>(`/complaints/${encodeURIComponent(id)}`);
  const [reason, setReason] = useState("");
  const { busy, error: fault, run } = useAction();
  return (
    <>
      <h1>{t("Report", "शिकायत")}</h1>
      <div className={ui.section}>
        {data ? <ComplaintView lang={lang} complaint={data} /> : <Waiting error={error} lang={lang} retry={reload} />}
        {data?.canAdd && <ReportAdditions lang={lang} number={data.number} files onAdded={reload} />}
        {data?.canAppeal && (
          <form
            className={ui.stack}
            onSubmit={async (event) => {
              event.preventDefault();
              if (await run(() => api(`/complaints/${data.number}/appeal`, { method: "POST", body: { reason } })))
                reload();
            }}
          >
            <h2>{t("Not right?", "सही नहीं लगा?")}</h2>
            <Field
              label={t("Tell a different reviewer why", "दूसरे जाँचकर्ता को कारण बताएँ")}
              help={t("You can appeal once.", "आप एक बार अपील कर सकते हैं।")}
            >
              {(field) => (
                <textarea
                  {...field}
                  required
                  minLength={10}
                  maxLength={2000}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              )}
            </Field>
            <Problem error={fault} lang={lang} />
            <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
              {t("Appeal", "अपील करें")}
            </button>
          </form>
        )}
      </div>
    </>
  );
}
