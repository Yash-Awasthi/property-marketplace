"use client";

import { type FormEvent, useState } from "react";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { categoryName, pick, statusName } from "@/lib/text";
import { DocumentUpload } from "./document-upload";
import { Field, Problem } from "./forms";
import ui from "./ui.module.css";
import { useAction } from "./use";

export interface ComplaintReply {
  number: number;
  category: string;
  description?: string;
  subjectType?: string;
  subjectId?: string | null;
  desk?: "urgent" | "complaints" | "appeals";
  officer?: string | null;
  files?: { documentId: string; createdAt: string }[];
  createdAt: string;
  acknowledgeBy: string;
  acknowledgedAt: string | null;
  resolveBy: string;
  resolvedAt: string | null;
  outcome: string | null;
  aboutDecision?: string | null;
  /** False when a changed decision could not be taken back any more. */
  undone?: boolean;
  replies: { body: string; createdAt: string; fromStaff: boolean }[];
  appeal: { reason: string; outcome: string | null; createdAt: string; decidedAt: string | null } | null;
  canAdd?: boolean;
  canAppeal: boolean;
}

/** What a changed decision does, by the action that was appealed. */
const UNDONE: Record<string, [en: string, hi: string]> = {
  "media.hide": ["The picture is public again.", "तस्वीर फिर से सबको दिखती है।"],
  "media.remove": ["The file is gone. Please send it again.", "फ़ाइल हट चुकी है। उसे दोबारा भेजें।"],
  "review.hide": ["The review is shown again.", "समीक्षा फिर से दिखती है।"],
  "locality_review.hide": ["The review is shown again.", "समीक्षा फिर से दिखती है।"],
  "offer.pause": [
    "The offer is checked again and goes live if all is well.",
    "प्रस्ताव की दोबारा जाँच होती है और सब ठीक होने पर वह फिर दिखेगा।",
  ],
  "property.freeze": ["The freeze has ended.", "संपत्ति पर लगी रोक हट गई है।"],
};
const TOO_LATE: [en: string, hi: string] = [
  "It could not be put back, because it was removed or closed in the meantime. A photo can be sent again.",
  "इसे वापस नहीं लाया जा सका, क्योंकि इस बीच इसे हटाया या बंद किया जा चुका है। फ़ोटो दोबारा भेजी जा सकती है।",
];

/** What came of a changed decision. A removed file is always asked for again. */
const afterChange = ({ aboutDecision, undone }: ComplaintReply) =>
  undone || aboutDecision === "media.remove" ? UNDONE[aboutDecision ?? ""] : aboutDecision ? TOO_LATE : undefined;

const DESKS: Record<"urgent" | "complaints" | "appeals", [en: string, hi: string]> = {
  urgent: ["Urgent desk", "तुरंत कार्रवाई वाली टीम"],
  complaints: ["Complaints desk", "शिकायत टीम"],
  appeals: ["Appeals desk", "अपील टीम"],
};

/** The team that has the report, and the officer who answers for it. */
export function InCharge({
  lang,
  desk,
  officer,
}: {
  lang: Language;
  desk?: keyof typeof DESKS;
  officer?: string | null;
}) {
  const t = pick(lang);
  return (
    <>
      {desk && t(...DESKS[desk])}
      {officer && `${desk ? ". " : ""}${t("Grievance officer:", "शिकायत अधिकारी:")} ${officer}`}
    </>
  );
}

export function ComplaintView({ lang, complaint }: { lang: Language; complaint: ComplaintReply }) {
  const t = pick(lang);
  const answered = complaint.replies.some((reply) => reply.fromStaff);
  const after = complaint.appeal?.outcome === "changed" && afterChange(complaint);
  return (
    <div className={ui.stack}>
      <dl className={ui.facts}>
        <div>
          <dt>{t("Report", "शिकायत")}</dt>
          <dd>
            {complaint.number}, {categoryName(lang, complaint.category)}
          </dd>
        </div>
        <div>
          <dt>{t("Sent", "भेजी गई")}</dt>
          <dd>{dayTime(complaint.createdAt, lang)}</dd>
        </div>
        <div>
          <dt>{complaint.resolvedAt ? t("Decided", "फ़ैसला हुआ") : t("Decision by", "फ़ैसला इस तारीख तक")}</dt>
          <dd>{dayTime(complaint.resolvedAt ?? complaint.resolveBy, lang)}</dd>
        </div>
        <div>
          <dt>{t("Status", "स्थिति")}</dt>
          <dd>
            {complaint.outcome
              ? statusName(lang, complaint.outcome)
              : answered
                ? t("Someone is looking at it", "कोई इसे देख रहा है")
                : t("Received", "मिल गई")}
          </dd>
        </div>
        {(complaint.desk || complaint.officer) && (
          <div>
            <dt>{t("In charge", "ज़िम्मेदार")}</dt>
            <dd>
              <InCharge lang={lang} desk={complaint.desk} officer={complaint.officer} />
            </dd>
          </div>
        )}
        {complaint.files && complaint.files.length > 0 && (
          <div>
            <dt>{t("Files added", "जोड़ी गई फ़ाइलें")}</dt>
            <dd>{complaint.files.length}</dd>
          </div>
        )}
      </dl>
      {complaint.description && <p>{complaint.description}</p>}
      {complaint.replies.length > 0 && (
        <ul className={ui.items}>
          {complaint.replies.map((reply) => (
            <li key={reply.createdAt}>
              <strong>{reply.fromStaff ? t("Our answer", "हमारा जवाब") : t("You", "आप")}</strong>
              <p>{reply.body}</p>
              <p className={ui.help}>{dayTime(reply.createdAt, lang)}</p>
            </li>
          ))}
        </ul>
      )}
      {complaint.appeal && (
        <p className={ui.note}>
          {t("Appeal:", "अपील:")}{" "}
          {complaint.appeal.outcome
            ? statusName(lang, complaint.appeal.outcome)
            : t("a different reviewer is deciding", "दूसरा जाँचकर्ता फ़ैसला करेगा")}
          {after && <> {t(...after)}</>}
        </p>
      )}
    </div>
  );
}

/**
 * Words and files for an open report. `code` is for a report followed without
 * its account; `files` is for someone signed in, as only the account that made
 * the report may send them.
 */
export function ReportAdditions({
  lang,
  number,
  code,
  files,
  onAdded,
}: {
  lang: Language;
  number: number;
  code?: string;
  files: boolean;
  onAdded?: () => void;
}) {
  const t = pick(lang);
  const [body, setBody] = useState("");
  const [added, setAdded] = useState(false);
  const { busy, error, run } = useAction();
  const add = async (part: { body: string } | { documentIds: string[] }) => {
    await api(`/complaints/${number}/additions`, { method: "POST", body: { ...part, ...(code && { code }) } });
    setAdded(true);
    onAdded?.();
  };
  const send = (event: FormEvent) => {
    event.preventDefault();
    setAdded(false);
    void run(async () => {
      await add({ body });
      setBody("");
    });
  };
  return (
    <div className={ui.stack}>
      <form className={ui.stack} onSubmit={send}>
        <Field label={t("Add something", "कुछ और जोड़ें")}>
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
        <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
          {t("Add to the report", "शिकायत में जोड़ें")}
        </button>
      </form>
      {files && (
        <DocumentUpload
          lang={lang}
          kind="other"
          label={t("Add a file", "फ़ाइल जोड़ें")}
          help={t("A screenshot or a paper. Up to 20 files.", "स्क्रीनशॉट या कागज़। 20 फ़ाइलें तक।")}
          onUploaded={(documentId) => add({ documentIds: [documentId] })}
        />
      )}
      {added && <p role="status">{t("Added to your report.", "आपकी शिकायत में जोड़ दिया गया।")}</p>}
    </div>
  );
}
