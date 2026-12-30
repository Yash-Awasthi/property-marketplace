"use client";

import { Fragment, useState } from "react";
import { Icon } from "@/components/icon";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { day, time } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, WARNINGS } from "@/lib/text";
import type { Message } from "@/lib/types";
import styles from "../chat.module.css";

/** What one person writes within this time stands together. */
const TOGETHER = 5 * 60_000;

export function Thread({
  lang,
  messages,
  myId,
  buyerId,
  otherRead,
}: {
  lang: Language;
  messages: Message[];
  myId: string | undefined;
  buyerId: string;
  otherRead: number;
}) {
  const t = pick(lang);
  return (
    <>
      {messages.map((message, index) => {
        const own = message.senderId === myId;
        // What a colleague wrote stands on the side of the office.
        const mine = own || (myId !== buyerId && message.senderId !== buyerId);
        const before = messages[index - 1];
        const newDay = day(message.sentAt, lang) !== (before ? day(before.sentAt, lang) : "");
        const first =
          newDay ||
          before?.senderId !== message.senderId ||
          before.kind !== message.kind ||
          Date.parse(message.sentAt) - Date.parse(before.sentAt) > TOGETHER;
        const read = message.sequence <= otherRead;
        return (
          <Fragment key={message.id}>
            {newDay && <li className={styles.day}>{day(message.sentAt, lang)}</li>}
            <li data-mine={mine} data-kind={message.kind} data-first={first ? "" : undefined}>
              {message.warning && !mine && (
                <div className={styles.warning} role="note">
                  <strong>{WARNINGS(lang, message.warning)}</strong>{" "}
                  <a href={`/${lang}/report?type=message&id=${message.id}`}>
                    {t("Report this message", "इस संदेश की शिकायत करें")}
                  </a>
                </div>
              )}
              <div className={styles.bubble}>
                {own ? (
                  <span className={ui.hidden}>{t("You:", "आप:")} </span>
                ) : (
                  <small className={first ? styles.who : ui.hidden}>
                    {message.senderName}
                    <span className={ui.hidden}>: </span>
                  </small>
                )}
                {message.body}
                {message.details.documentId && <SharedFile lang={lang} id={message.details.documentId} />}
                <small className={styles.meta}>
                  {!mine && !message.warning && message.kind !== "system" && (
                    <>
                      <a href={`/${lang}/report?type=message&id=${message.id}`} title={t("Report", "शिकायत करें")}>
                        <Icon name="flag" size={14} />
                        <span className={ui.hidden}>
                          {t("Report", "शिकायत करें")}: {message.body}
                        </span>
                      </a>
                    </>
                  )}
                  {time(message.sentAt, lang)}
                  {mine && (
                    <>
                      <span className={ui.hidden}>{read ? t(", read", ", पढ़ा गया") : t(", sent", ", भेजा गया")}</span>
                      <Ticks read={read} />
                    </>
                  )}
                </small>
              </div>
            </li>
          </Fragment>
        );
      })}
    </>
  );
}

/** One tick for sent, two for read, as people know it from other chats. */
const Ticks = ({ read }: { read: boolean }) => (
  <svg className={styles.ticks} data-read={read ? "" : undefined} viewBox="0 0 20 12" aria-hidden="true">
    <path d="M1.5 6.4l3.4 3.4L11.4 2" />
    {read && <path d="M8.6 9.1l.7.7L15.8 2" />}
  </svg>
);

/** The link is made when it is asked for, and lasts five minutes. */
function SharedFile({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [url, setUrl] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  return (
    <span className={ui.stack}>
      {url ? (
        <a className={styles.file} href={url} target="_blank" rel="noreferrer">
          <Icon name="eye" size={20} />
          {t("Open the file", "फ़ाइल खोलें")}
        </a>
      ) : (
        <button
          type="button"
          className={styles.file}
          disabled={busy}
          onClick={() =>
            run(async () => {
              const link = await api<{ url: string; seconds: number }>(`/documents/${id}/link`);
              setUrl(link.url);
              setTimeout(() => setUrl(null), link.seconds * 1000);
            })
          }
        >
          <Icon name="file-text" size={20} />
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
