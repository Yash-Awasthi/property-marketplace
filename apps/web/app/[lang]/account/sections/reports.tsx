"use client";

import { type FormEvent, useState } from "react";
import { type ComplaintReply, ComplaintView } from "@/components/complaint";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { categoryName, pick, statusName } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";
import { useShown } from "./more";

type Report = ComplaintReply & {
  desk: "appeals" | "urgent" | "complaints";
  officer: string | null;
  canAdd: boolean;
  files?: { documentId: string; createdAt: string }[];
};

/** The server takes no more for one report. */
const MOST_FILES = 20;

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
  const { data, error, reload } = useLoad<Report>(`/complaints/${encodeURIComponent(id)}`);
  const [reason, setReason] = useState("");
  const { busy, error: fault, run } = useAction();
  return (
    <>
      <h1>{t("Report", "शिकायत")}</h1>
      <div className={ui.section}>
        {data ? <ComplaintView lang={lang} complaint={data} /> : <Waiting error={error} lang={lang} retry={reload} />}
        {data && <InCharge lang={lang} report={data} />}
        {data?.canAdd && <Additions lang={lang} report={data} added={reload} />}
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

function InCharge({ lang, report }: { lang: Language; report: Report }) {
  const t = pick(lang);
  const desks = {
    appeals: t("Appeals desk", "अपील डेस्क"),
    urgent: t("Urgent desk", "तत्काल डेस्क"),
    complaints: t("Complaints desk", "शिकायत डेस्क"),
  };
  return (
    <>
      <dl className={ui.facts}>
        <div>
          <dt>{t("Handled by", "कौन देख रहा है")}</dt>
          <dd>{desks[report.desk]}</dd>
        </div>
        {report.officer && (
          <div>
            <dt>{t("Grievance officer", "शिकायत अधिकारी")}</dt>
            <dd>{report.officer}</dd>
          </div>
        )}
      </dl>
      {Boolean(report.files?.length) && (
        <>
          <h2>{t("Files you sent", "आपकी भेजी फ़ाइलें")}</h2>
          <ul className={ui.items}>
            {report.files!.map((file, index) => (
              <li key={file.documentId}>
                {t("File", "फ़ाइल")} {index + 1}, {day(file.createdAt, lang)}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** Words and files for a report that is not yet decided. */
function Additions({ lang, report, added }: { lang: Language; report: Report; added: () => void }) {
  const t = pick(lang);
  const [body, setBody] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const path = `/complaints/${report.number}/additions`;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSent(false);
    if (await run(() => api(path, { method: "POST", body: { body } }))) {
      setBody("");
      setSent(true);
      added();
    }
  };
  return (
    <section className={ui.stack}>
      <h2>{t("Add to this report", "इस शिकायत में जोड़ें")}</h2>
      <form className={ui.stack} onSubmit={submit}>
        <Field label={t("More details", "और जानकारी")}>
          {(field) => (
            <textarea
              {...field}
              required
              maxLength={5000}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          )}
        </Field>
        <Problem error={error} lang={lang} />
        {sent && <p role="status">{t("Added.", "जोड़ दिया गया।")}</p>}
        <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy || !body.trim()}>
          {t("Add", "जोड़ें")}
        </button>
      </form>
      {(report.files?.length ?? 0) < MOST_FILES && (
        <DocumentUpload
          lang={lang}
          kind="other"
          label={t("Add a file", "फ़ाइल जोड़ें")}
          help={t(`Up to ${MOST_FILES} files in all.`, `कुल ${MOST_FILES} फ़ाइलें तक।`)}
          onUploaded={async (documentId) => {
            await api(path, { method: "POST", body: { documentIds: [documentId] } });
            added();
          }}
        />
      )}
    </section>
  );
}
