"use client";

import { type FormEvent, useRef } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Icon } from "@/components/icon";
import ui from "@/components/ui.module.css";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Conversation } from "@/lib/types";
import styles from "../chat.module.css";

export function Composer({
  lang,
  data,
  text,
  setText,
  submit,
  sendFile,
}: {
  lang: Language;
  data: Conversation;
  text: string;
  setText: (text: string) => void;
  submit: (event: FormEvent) => void;
  sendFile: (documentId: string, name: string) => void;
}) {
  const t = pick(lang);
  const more = useRef<HTMLDetailsElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <div className={styles.foot}>
      {!data.blocked && (
        <details ref={more} className={styles.attach}>
          <summary title={t("Send a photo or paper", "फ़ोटो या कागज़ भेजें")}>
            <Icon name="plus" size={24} />
            <span className={ui.hidden}>{t("Send a photo or paper", "फ़ोटो या कागज़ भेजें")}</span>
          </summary>
          <div>
            <DocumentUpload
              lang={lang}
              kind="chat"
              label={t("Choose a file", "फ़ाइल चुनें")}
              help={t(
                "Only the two of you can open it. We remove the hidden position from photos.",
                "इसे केवल आप दोनों खोल सकते हैं। फ़ोटो से छिपी हुई जगह हम हटा देते हैं।",
              )}
              onUploaded={async (documentId, file) => {
                sendFile(documentId, file.name.slice(-200));
                if (more.current) more.current.open = false;
              }}
            />
          </div>
        </details>
      )}
      <form
        className={styles.write}
        onSubmit={(event) => {
          submit(event);
          // The keyboard of a phone stays for the next message.
          field.current?.focus();
        }}
      >
        <label className={ui.hidden} htmlFor="message">
          {t("Message", "संदेश")}
        </label>
        <textarea
          ref={field}
          id="message"
          rows={1}
          maxLength={4000}
          aria-describedby="message-note"
          placeholder={t("Write a message", "संदेश लिखें")}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // On the keyboard of a phone Enter makes a new line, as in other chats, and the button sends.
            const typing = event.nativeEvent.isComposing || event.shiftKey || !matchMedia("(hover: hover)").matches;
            if (event.key === "Enter" && !typing) submit(event);
          }}
        />
        <button type="submit" className={styles.send} disabled={!text.trim() || data.blocked}>
          <Icon name="paper-plane-tilt" size={22} />
          <span className={ui.hidden}>{t("Send", "भेजें")}</span>
        </button>
      </form>
      <p className={styles.note} id="message-note">
        {t(
          "A program checks messages before they are delivered. Phone numbers, links and property not listed here are not passed on.",
          "संदेश पहुँचने से पहले प्रोग्राम उन्हें जाँचता है। फ़ोन नंबर, लिंक और यहाँ न डाली गई संपत्ति की बात आगे नहीं भेजी जाती।",
        )}
      </p>
    </div>
  );
}
