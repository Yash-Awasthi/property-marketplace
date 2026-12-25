"use client";

import { type ReactNode, useContext, useState } from "react";
import { Badge, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { categoryName, pick, statusName } from "@/lib/text";
import { Around, Decide } from "../decide";
import { propertyPath } from "../workspace";

// biome-ignore lint/suspicious/noExplicitAny: every queue has its own columns, read only in its own row
export type Row = any;

export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className={ui.facts}>
    {rows
      .filter(([, value]) => value !== null && value !== undefined && value !== "")
      .map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
  </dl>
);

export function ComplaintRow({ lang, row }: { lang: Language; row: Row }) {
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

export function AppealRow({ lang, row, done, myId }: { lang: Language; row: Row; done: () => void; myId: string }) {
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

/** Private chats open only for a named report, for one hour. */
function ReportedChat({ lang, id, number }: { lang: Language; id: string; number: number }) {
  const t = pick(lang);
  const [messages, setMessages] = useState<Row[] | null>(null);
  if (messages) {
    return (
      <ol className={ui.items}>
        {messages.map((message) => (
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
        done={async () => setMessages((await api<{ items: Row[] }>(`/staff/conversations/${id}/messages`)).items)}
        choices={[
          {
            label: t("Open for one hour", "एक घंटे के लिए खोलें"),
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
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const publicPath: Record<string, string> = { property: "property", account: "seller" };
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
                {data.subjectType}
              </a>
            ) : (
              `${data.subjectType} ${data.subjectId ?? ""}`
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
      {onProperty && (
        <p>
          <a href={onProperty}>{t("Act on the property", "संपत्ति पर कार्रवाई करें")}</a>
        </p>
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
              <Decide
                lang={lang}
                path={`/staff/complaints/${data.number}/decision`}
                done={changed}
                choices={[
                  { label: t("The report is right", "शिकायत सही है"), body: { outcome: "upheld" } },
                  { label: t("The report is not right", "शिकायत सही नहीं"), body: { outcome: "not_upheld" } },
                ]}
              />
            </>
          )}
        </>
      )}
    </>
  );
}
