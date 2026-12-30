"use client";

import { type ReactNode, useContext, useState } from "react";
import { Badge, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { subjectName } from "@/lib/staff-text";
import { categoryName, pick, statusName } from "@/lib/text";
import { Around, Decide } from "../decide";
import { propertyPath } from "../workspace";
import { Paper } from "./papers";
import { PlaceReviewCase } from "./place-reviews";

// biome-ignore lint/suspicious/noExplicitAny: every queue has its own columns, read only in its own row
export type Row = any;

/** A list as a value stands on lines of its own. */
export const Facts = ({ rows }: { rows: [string, ReactNode | string[]][] }) => (
  <dl className={ui.facts}>
    {rows
      .filter(
        ([, value]) =>
          value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && value.length === 0),
      )
      .map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{Array.isArray(value) ? value.map((line) => <div key={String(line)}>{line}</div>) : value}</dd>
        </div>
      ))}
  </dl>
);

interface Queued {
  number: number;
  category: string;
  description: string;
  acknowledgedAt: string | null;
  acknowledgeBy: string;
  resolveBy: string;
}

interface Appealed {
  number: number;
  category: string;
  aboutDecision: string | null;
  outcome: string | null;
  reason: string;
  firstReviewer: string;
}

export function ComplaintRow({ lang, row }: { lang: Language; row: Queued }) {
  const t = pick(lang);
  const due = new Date(row.acknowledgedAt ? row.resolveBy : row.acknowledgeBy);
  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <h2>
          <a href={`/${lang}/staff/complaints/${row.number}`}>
            {row.number}, {categoryName(lang, row.category)}
          </a>
        </h2>
        <Badge tone={due.getTime() < Date.now() + 86_400_000 ? "bad" : "wait"}>
          {row.acknowledgedAt ? t("Decide by", "फ़ैसला करें") : t("Answer by", "जवाब दें")} {dayTime(due, lang)}
        </Badge>
      </div>
      <p>{row.description}</p>
    </>
  );
}

export function AppealRow({
  lang,
  row,
  done,
  myId,
}: {
  lang: Language;
  row: Appealed;
  done: () => void;
  myId: string;
}) {
  const t = pick(lang);
  const { say } = useContext(Around);
  return (
    <>
      <h2>
        {row.number}, {categoryName(lang, row.category)}
      </h2>
      <Facts
        rows={[
          [t("First decision", "पहला फ़ैसला"), statusName(lang, row.outcome ?? "")],
          [t("Appeal", "अपील"), row.reason],
        ]}
      />
      {row.aboutDecision === "media.remove" && (
        <p className={ui.note}>
          {t(
            "The file is already gone. If you change the decision, the seller is asked to send it again.",
            "फ़ाइल पहले ही हट चुकी है। फ़ैसला बदलने पर विक्रेता से उसे दोबारा भेजने को कहा जाता है।",
          )}
        </p>
      )}
      {row.firstReviewer === myId ? (
        <p>
          {t("You made the first decision, so somebody else must decide.", "पहला फ़ैसला आपका था, इसलिए कोई और तय करेगा।")}
        </p>
      ) : (
        <Decide
          lang={lang}
          path={`/staff/complaints/${row.number}/appeal-decision`}
          done={(answer) => {
            if (answer?.approvalId) {
              say(
                t(
                  "Saved. The ban ends only after an administrator approves it under Second approval.",
                  "सहेजा गया। दूसरी मंज़ूरी में प्रशासक की मंज़ूरी के बाद ही रोक हटेगी।",
                ),
              );
            } else if (answer?.undone === false && row.aboutDecision !== "media.remove") {
              say(
                t(
                  "Saved. It could not be put back, because it was removed or closed in the meantime. The person reads this too.",
                  "सहेजा गया। इसे वापस नहीं लाया जा सका, क्योंकि इस बीच इसे हटाया या बंद किया जा चुका है। व्यक्ति को भी यह दिखता है।",
                ),
              );
            }
            done();
          }}
          choices={[
            { label: t("Keep the decision", "फ़ैसला कायम रखें"), body: { outcome: "kept" } },
            { label: t("Change it", "फ़ैसला बदलें"), body: { outcome: "changed" } },
          ]}
        />
      )}
    </>
  );
}

/** Private chats open only for a named report, for a short time. */
function ReportedChat({ lang, id, number }: { lang: Language; id: string; number: number }) {
  const t = pick(lang);
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useLoad<{ items: Row[] }>(open ? `/staff/conversations/${id}/messages` : null);
  if (open) {
    if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
    return (
      <ol className={ui.items}>
        {data.items.map((message) => (
          <li key={message.sequence}>
            <p>{message.body}</p>
            <p className={ui.help}>
              {t("Person", "व्यक्ति")} {message.senderId.slice(-4)}, {dayTime(message.sentAt, lang)}
            </p>
          </li>
        ))}
      </ol>
    );
  }
  return (
    <>
      <h3>{t("Read the chat", "बातचीत पढ़ें")}</h3>
      <Decide
        lang={lang}
        path="/staff/access"
        reasonLabel={t("Why you need to read it (recorded)", "पढ़ने की ज़रूरत क्यों है (दर्ज होगा)")}
        done={() => setOpen(true)}
        choices={[
          {
            label: t("Open for 30 minutes", "30 मिनट के लिए खोलें"),
            body: { subjectType: "conversation", subjectId: id, complaint: number },
          },
        ]}
      />
    </>
  );
}

/** `inside` is set on the property's own page, which then hears about a decision. */
export function Complaint({
  lang,
  number,
  reviewer,
  inside,
}: {
  lang: Language;
  number: string;
  reviewer: boolean;
  inside?: () => void;
}) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Row>(`/staff/complaints/${encodeURIComponent(number)}`);
  const [withGroup, setWithGroup] = useState(false);
  // The server also refuses staff a report about themselves.
  if (error?.status === 403 || error?.status === 404) {
    return (
      <>
        <Problem error={error} lang={lang} />
        <p>
          {t(
            "You cannot open this report. A report about you or something of yours is answered by a colleague.",
            "आप यह शिकायत नहीं खोल सकते। आपके या आपकी किसी चीज़ के बारे में शिकायत का जवाब कोई सहकर्मी देता है।",
          )}{" "}
          {!inside && <a href={`/${lang}/staff/complaints`}>{t("All reports", "सभी शिकायतें")}</a>}
        </p>
      </>
    );
  }
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const publicPath: Record<string, string> = { property: "property", account: "seller", business: "business" };
  const onProperty = !inside && propertyPath(lang, data);
  const changed = () => {
    reload();
    inside?.();
  };
  return (
    <>
      <h2>
        {data.number}, {categoryName(lang, data.category)}
      </h2>
      <Facts
        rows={[
          [t("Received", "मिली"), dayTime(data.createdAt, lang)],
          [t("Answer by", "जवाब दें"), dayTime(data.acknowledgeBy, lang)],
          [t("Decide by", "फ़ैसला करें"), dayTime(data.resolveBy, lang)],
          [t("Other reports about this", "इस बारे में दूसरी शिकायतें"), data.otherReports],
          [
            t("About", "किस बारे में"),
            publicPath[data.subjectType] ? (
              <a key="about" href={`/${lang}/${publicPath[data.subjectType]}/${data.subjectId}`}>
                {subjectName(lang, data.subjectType)}
              </a>
            ) : (
              `${subjectName(lang, data.subjectType)} ${data.subjectId ?? ""}`
            ),
          ],
        ]}
      />
      <p>{data.description}</p>
      <ul className={ui.items}>
        {data.replies.map((reply: Row) => (
          <li key={reply.id}>
            <p>{reply.body}</p>
            <p className={ui.help}>{dayTime(reply.createdAt, lang)}</p>
          </li>
        ))}
      </ul>
      {data.files.length > 0 && (
        <>
          <h3>{t("Files with the report", "शिकायत के साथ फ़ाइलें")}</h3>
          {data.files.map((file: Row) => (
            <Paper key={file.documentId} lang={lang} id={file.documentId} report={data.number} />
          ))}
        </>
      )}
      {data.group.length > 0 && (
        <details>
          <summary>
            {t(
              `${data.group.length} more open ${data.group.length === 1 ? "report" : "reports"} about the same thing`,
              `इसी चीज़ के बारे में ${data.group.length} और खुली शिकायतें`,
            )}
          </summary>
          <ul className={ui.items}>
            {data.group.map((other: Row) => (
              <li key={other.number}>
                <a href={`/${lang}/staff/complaints/${other.number}`}>
                  {other.number}, {categoryName(lang, other.category)}
                </a>
                <p>{other.description}</p>
                <p className={ui.help}>
                  {t("Decide by", "फ़ैसला करें")} {dayTime(other.resolveBy, lang)}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
      {onProperty && (
        <p>
          <a href={onProperty}>{t("Act on the property", "संपत्ति पर कार्रवाई करें")}</a>
        </p>
      )}
      {data.subjectType === "locality_review" && (
        <PlaceReviewCase lang={lang} id={data.subjectId} reviewer={reviewer} />
      )}
      {reviewer && data.conversationId && <ReportedChat lang={lang} id={data.conversationId} number={data.number} />}
      {data.resolvedAt ? (
        <Badge>{statusName(lang, data.outcome)}</Badge>
      ) : (
        <>
          <h3>{t("Answer", "जवाब")}</h3>
          <Decide
            lang={lang}
            path={`/staff/complaints/${data.number}/reply`}
            done={changed}
            reasonKey="body"
            reasonLabel={t("The reporter reads this", "शिकायत करने वाला इसे पढ़ेगा")}
            choices={[{ label: t("Send the answer", "जवाब भेजें"), body: {} }]}
          />
          {reviewer && (
            <>
              <h3>{t("Decide", "फ़ैसला")}</h3>
              <p className={ui.help}>
                {t(
                  "The reporter gets the notice “Your report has been decided.” and reads your reason.",
                  "शिकायत करने वाले को सूचना जाती है “आपकी शिकायत पर फ़ैसला हो गया।” और वे आपका कारण पढ़ते हैं।",
                )}
              </p>
              {data.group.some((other: Row) => other.category === data.category) && (
                <label className={ui.tick}>
                  <input type="checkbox" checked={withGroup} onChange={(event) => setWithGroup(event.target.checked)} />
                  <span>
                    {t(
                      "Decide the other open reports of this kind about the same thing too",
                      "इसी चीज़ के बारे में इसी तरह की बाकी खुली शिकायतों पर भी यही फ़ैसला करें",
                    )}
                  </span>
                </label>
              )}
              <Decide
                lang={lang}
                path={`/staff/complaints/${data.number}/decision`}
                done={changed}
                choices={[
                  { label: t("The report is right", "शिकायत सही है"), body: { outcome: "upheld", withGroup } },
                  { label: t("The report is not right", "शिकायत सही नहीं"), body: { outcome: "not_upheld", withGroup } },
                ]}
              />
              {data.desk === "urgent" && (
                <details>
                  <summary>{t("This is not urgent", "यह ज़रूरी नहीं है")}</summary>
                  <Decide
                    lang={lang}
                    path={`/staff/complaints/${data.number}/lower`}
                    done={changed}
                    reasonLabel={t("Why the usual time is enough", "सामान्य समय क्यों काफ़ी है")}
                    choices={[{ label: t("Give it the usual time", "सामान्य समय दें"), body: { withGroup } }]}
                  />
                </details>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
