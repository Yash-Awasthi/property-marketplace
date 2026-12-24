"use client";

import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { categoryName, pick, statusName } from "@/lib/text";
import ui from "./ui.module.css";

export interface ComplaintReply {
  number: number;
  category: string;
  description?: string;
  createdAt: string;
  acknowledgeBy: string;
  acknowledgedAt: string | null;
  resolveBy: string;
  resolvedAt: string | null;
  outcome: string | null;
  replies: { body: string; createdAt: string; fromStaff: boolean }[];
  appeal: { reason: string; outcome: string | null; createdAt: string; decidedAt: string | null } | null;
  canAppeal: boolean;
}

export function ComplaintView({ lang, complaint }: { lang: Language; complaint: ComplaintReply }) {
  const t = pick(lang);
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
              : complaint.acknowledgedAt
                ? t("Someone is looking at it", "कोई इसे देख रहा है")
                : t("Received", "मिल गई")}
          </dd>
        </div>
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
        </p>
      )}
    </div>
  );
}
