"use client";

import type { RefObject } from "react";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Message } from "@/lib/types";
import styles from "../chat.module.css";
import { Thread } from "./thread";

export interface Unsent {
  id: string;
  body: string;
  documentId?: string;
  problem?: string;
  /** Goes again by itself when the connection is back. */
  retry?: boolean;
}

export function MessageList({
  lang,
  list,
  loaded,
  oldest,
  showOlder,
  messages,
  myId,
  otherName,
  otherRead,
  unsent,
  send,
  setUnsent,
}: {
  lang: Language;
  list: RefObject<HTMLOListElement | null>;
  loaded: boolean;
  oldest: number;
  showOlder: () => void;
  messages: Message[];
  myId: string | undefined;
  otherName: string;
  otherRead: number;
  unsent: Unsent[];
  send: (message: Unsent) => void;
  setUnsent: (change: (old: Unsent[]) => Unsent[]) => void;
}) {
  const t = pick(lang);
  return (
    <ol ref={list} className={styles.messages} aria-live="polite">
      {!loaded && <li>{t("Loading", "लोड हो रहा है")}</li>}
      {oldest > 1 && (
        <li>
          <button type="button" className={styles.link} onClick={showOlder}>
            {t("Show older messages", "पुराने संदेश दिखाएँ")}
          </button>
        </li>
      )}
      <Thread lang={lang} messages={messages} myId={myId} otherName={otherName} otherRead={otherRead} />
      {unsent.map((message) => (
        <li key={message.id} data-mine="true">
          <div className={styles.bubble} data-unsent="true">
            {message.body}
            <small>{message.problem ?? t("sending", "भेजा जा रहा है")}</small>
          </div>
          {message.problem && (
            <div className={ui.row}>
              <button type="button" className={styles.link} onClick={() => send(message)}>
                {t("Try again", "फिर भेजें")}
              </button>
              <button
                type="button"
                className={styles.link}
                onClick={() => setUnsent((old) => old.filter((item) => item.id !== message.id))}
              >
                {t("Remove", "हटाएँ")}
              </button>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
