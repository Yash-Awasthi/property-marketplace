"use client";

import { useState } from "react";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { day, time } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, WARNINGS } from "@/lib/text";
import type { Message } from "@/lib/types";
import styles from "../chat.module.css";

export function Thread({
  lang,
  messages,
  myId,
  otherName,
  otherRead,
}: {
  lang: Language;
  messages: Message[];
  myId: string | undefined;
  otherName: string;
  otherRead: number;
}) {
  const t = pick(lang);
  return (
    <>
      {messages.map((message, index) => {
        const mine = message.senderId === myId;
        const newDay = day(message.sentAt, lang) !== (index ? day(messages[index - 1]!.sentAt, lang) : "");
        return (
          <li key={message.id} data-mine={mine} data-kind={message.kind}>
            {newDay && <p className={styles.day}>{day(message.sentAt, lang)}</p>}
            {message.warning && !mine && (
              <div className={styles.warning} role="note">
                <strong>{WARNINGS(lang, message.warning)}</strong>{" "}
                <a href={`/${lang}/report?type=message&id=${message.id}`}>
                  {t("Report this message", "इस संदेश की शिकायत करें")}
                </a>
              </div>
            )}
            <div className={styles.bubble}>
              <span className={ui.hidden}>{mine ? t("You:", "आप:") : `${otherName}:`} </span>
              {message.body}
              {message.details.documentId && <SharedFile lang={lang} id={message.details.documentId} />}
              <small>
                {time(message.sentAt, lang)}
                {!mine && !message.warning && message.kind !== "system" && (
                  <>
                    {" "}
                    <a href={`/${lang}/report?type=message&id=${message.id}`}>
                      {t("Report", "शिकायत करें")}
                      <span className={ui.hidden}>: {message.body}</span>
                    </a>
                  </>
                )}
                {mine && (message.sequence <= otherRead ? t(", read", ", पढ़ा गया") : t(", sent", ", भेजा गया"))}
              </small>
            </div>
          </li>
        );
      })}
    </>
  );
}

/** The link is made when it is asked for, and lasts five minutes. */
function SharedFile({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [url, setUrl] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <span className={ui.stack}>
      {url ? (
        <a href={url} target="_blank" rel="noreferrer">
          {t("Open the file", "फ़ाइल खोलें")}
        </a>
      ) : (
        <button
          type="button"
          className={styles.link}
          disabled={busy}
          onClick={() =>
            run(async () => {
              const link = await api<{ url: string; seconds: number }>(`/documents/${id}/link`);
              setUrl(link.url);
              setTimeout(() => setUrl(null), link.seconds * 1000);
            })
          }
        >
          {t("Get the file", "फ़ाइल लें")}
        </button>
      )}
      {error && (
        <small role="status">
          {error.code === "NOT_FOUND"
            ? t("It is still being checked. Try again in a moment.", "इसकी जाँच चल रही है। थोड़ी देर में फिर कोशिश करें।")
            : error.message}
        </small>
      )}
    </span>
  );
}
