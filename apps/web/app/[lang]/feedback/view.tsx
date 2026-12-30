"use client";

import { type FormEvent, useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

export function Feedback({ lang, page }: { lang: Language; page: string | null }) {
  const t = pick(lang);
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState("");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const names = [
    t("Very bad", "बहुत बुरा"),
    t("Bad", "बुरा"),
    t("All right", "ठीक"),
    t("Good", "अच्छा"),
    t("Very good", "बहुत अच्छा"),
  ];
  const send = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api("/feedback", { method: "POST", body: { rating, body, ...(page && { page }) } });
      setSent(true);
    });
  };
  if (sent) {
    return (
      <p className={`${ui.note} ${ui.good}`} role="status">
        {t("Thank you. We read every one of these.", "धन्यवाद। हम हर राय पढ़ते हैं।")}
      </p>
    );
  }
  return (
    <form className={ui.stack} onSubmit={send}>
      <fieldset className={ui.group}>
        <legend>{t("How is the site for you?", "साइट आपको कैसी लगी?")}</legend>
        <div className={ui.choices}>
          {names.map((name, at) => (
            <label key={name} className={ui.choice}>
              <input
                type="radio"
                name="rating"
                required
                checked={rating === at + 1}
                onChange={() => setRating(at + 1)}
              />
              <span>{name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field
        label={t("What should be better?", "क्या बेहतर होना चाहिए?")}
        help={t("No phone numbers or codes, please.", "कृपया फ़ोन नंबर या कोड न लिखें।")}
        fault={error?.fields.body}
      >
        {(field) => (
          <textarea {...field} maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} />
        )}
      </Field>
      {page && <p className={ui.help}>{t(`About the page ${page}`, `पेज ${page} के बारे में`)}</p>}
      <Problem error={error} lang={lang} />
      <button type="submit" className={ui.button} disabled={busy}>
        {t("Send", "भेजें")}
      </button>
    </form>
  );
}
