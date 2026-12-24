"use client";

import { type FormEvent, useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { OwnOffer } from "@/lib/types";
import { why } from "./why";

export function Removed({ lang, offer }: { lang: Language; offer: OwnOffer }) {
  const t = pick(lang);
  return (
    <div className={`${ui.note} ${ui.alarm} ${ui.section}`}>
      <p>
        <strong>{t("Our staff removed this offer.", "हमारे कर्मचारी ने यह प्रस्ताव हटा दिया।")}</strong>{" "}
        {offer.closedReason && why(lang, offer.closedReason)}
      </p>
      <Appeal lang={lang} path={`/offers/${offer.id}/appeal`} />
    </div>
  );
}

/** A removed offer has its own route. Every other decision is appealed by the number of what it was about. */
export function Appeal({ lang, path }: { lang: Language; path: string }) {
  const t = pick(lang);
  const [reason, setReason] = useState("");
  const [number, setNumber] = useState<number | null>(null);
  const { busy, error, run } = useAction();
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const reply = await run(() => api<{ number: number }>(path, { method: "POST", body: { reason } }));
    if (reply) setNumber(reply.number);
  };
  if (number) {
    return (
      <p role="status">
        {t("A different reviewer will decide your appeal.", "आपकी अपील पर दूसरा जाँचकर्ता फ़ैसला करेगा।")}{" "}
        <a href={`/${lang}/account/reports/${number}`}>{t(`Follow it: ${number}`, `स्थिति देखें: ${number}`)}</a>
      </p>
    );
  }
  return (
    <form className={ui.stack} onSubmit={send}>
      <Field
        label={t("Why should we change this?", "हम इसे क्यों बदलें?")}
        help={t("You can appeal once. At least 10 letters.", "आप एक बार अपील कर सकते हैं। कम से कम 10 अक्षर।")}
        fault={error?.fields.reason}
      >
        {(field) => (
          <textarea
            {...field}
            required
            minLength={10}
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <Problem error={error} lang={lang} />
      <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
        {t("Appeal", "अपील करें")}
      </button>
    </form>
  );
}
