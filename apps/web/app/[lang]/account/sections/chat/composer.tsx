"use client";

import type { FormEvent } from "react";
import { DocumentUpload } from "@/components/document-upload";
import ui from "@/components/ui.module.css";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Conversation } from "@/lib/types";
import styles from "../chat.module.css";

export function Composer({
  lang,
  data,
  otherName,
  text,
  setText,
  submit,
  sendFile,
}: {
  lang: Language;
  data: Conversation;
  otherName: string;
  text: string;
  setText: (text: string) => void;
  submit: (event: FormEvent) => void;
  sendFile: (documentId: string, name: string) => void;
}) {
  const t = pick(lang);
  return (
    <>
      <form className={styles.write} onSubmit={submit}>
        <label className={ui.hidden} htmlFor="message">
          {t("Message", "संदेश")}
        </label>
        <textarea
          id="message"
          rows={2}
          maxLength={4000}
          aria-describedby="message-note"
          placeholder={t("Write a message", "संदेश लिखें")}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
          }}
        />
        <button type="submit" className={ui.button} disabled={!text.trim() || data.blocked}>
          {t("Send", "भेजें")}
        </button>
      </form>
      <p className={ui.help} id="message-note">
        {t(
          `A phone number you write in a message is visible to ${otherName}.`,
          `संदेश में लिखा गया फ़ोन नंबर ${otherName} को दिखता है।`,
        )}
      </p>
      {!data.blocked && (
        <details className={ui.stack}>
          <summary>{t("Send a photo or paper", "फ़ोटो या कागज़ भेजें")}</summary>
          <DocumentUpload
            lang={lang}
            kind="chat"
            label={t("Choose a file", "फ़ाइल चुनें")}
            help={t(
              "Only the two of you can open it. We remove the hidden position from photos.",
              "इसे केवल आप दोनों खोल सकते हैं। फ़ोटो से छिपी हुई जगह हम हटा देते हैं।",
            )}
            onUploaded={async (documentId, file) => sendFile(documentId, file.name.slice(-200))}
          />
        </details>
      )}
    </>
  );
}
