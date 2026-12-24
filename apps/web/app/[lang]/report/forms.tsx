"use client";

import { type FormEvent, useState } from "react";
import { type ComplaintReply, ComplaintView } from "@/components/complaint";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useKept } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { CATEGORIES, categoryName, pick } from "@/lib/text";

interface Made {
  number: number;
  code: string;
  acknowledgeBy: string;
  resolveBy: string;
}

export function ReportForm({ lang, subject }: { lang: Language; subject: { type: string; id: string } | null }) {
  const t = pick(lang);
  const [form, setForm, forget] = useKept(`report:${subject?.id ?? "service"}`, {
    category: subject ? "fake_listing" : "service",
    description: "",
  });
  const [made, setMade] = useState<Made | null>(null);
  const { busy, error, run } = useAction();

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const reply = await run(() =>
      api<Made>("/complaints", {
        method: "POST",
        body: { ...form, subjectType: subject?.type ?? "service", ...(subject && { subjectId: subject.id }) },
      }),
    );
    if (reply) {
      forget();
      setMade(reply);
    }
  };

  if (made) {
    return (
      <div className={`${ui.note} ${ui.good} ${ui.section}`} role="status">
        <p>
          <strong>
            {t("Your report number is", "आपकी शिकायत का नंबर है")} {made.number}
          </strong>
        </p>
        <p>
          {t("First answer by", "पहला जवाब")} {dayTime(made.acknowledgeBy, lang)}. {t("Decision by", "फ़ैसला")}{" "}
          {dayTime(made.resolveBy, lang)}.
        </p>
        <p>
          {t("Without an account, keep this code to follow it:", "खाता न हो तो स्थिति देखने के लिए यह कोड रखें:")}{" "}
          <code>{made.code}</code>
        </p>
      </div>
    );
  }
  return (
    <form className={`${ui.stack} ${ui.section}`} onSubmit={send}>
      <Field label={t("What is wrong?", "क्या गलत है?")}>
        {(field) => (
          <select
            {...field}
            value={form.category}
            onChange={(event) => setForm({ ...form, category: event.target.value })}
          >
            {Object.keys(CATEGORIES).map((key) => (
              <option key={key} value={key}>
                {categoryName(lang, key)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={t("Tell us what happened", "क्या हुआ, बताइए")}
        help={t("Do not write passwords, codes or card numbers.", "पासवर्ड, कोड या कार्ड नंबर न लिखें।")}
      >
        {(field) => (
          <textarea
            {...field}
            required
            minLength={5}
            maxLength={5000}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />
        )}
      </Field>
      <Problem error={error} lang={lang} />
      <button type="submit" className={ui.button} disabled={busy}>
        {busy ? t("Sending", "भेजा जा रहा है") : t("Send the report", "शिकायत भेजें")}
      </button>
    </form>
  );
}

export function FollowForm({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const [found, setFound] = useState<ComplaintReply | null>(null);
  const { busy, error, run } = useAction();
  return (
    <>
      <form
        className={ui.stack}
        onSubmit={async (event) => {
          event.preventDefault();
          const query = code ? `?code=${encodeURIComponent(code.trim())}` : "";
          const reply = await run(() => api<ComplaintReply>(`/complaints/${Number(number) || 0}${query}`));
          if (reply) setFound(reply);
        }}
      >
        <div className={ui.two}>
          <Field label={t("Report number", "शिकायत नंबर")}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                inputMode="numeric"
                required
                value={number}
                onChange={(event) => setNumber(event.target.value)}
              />
            )}
          </Field>
          <Field label={t("Code", "कोड")}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                autoComplete="off"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            )}
          </Field>
        </div>
        <Problem error={error} lang={lang} />
        <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
          {t("Show", "देखें")}
        </button>
      </form>
      {found && <ComplaintView lang={lang} complaint={found} />}
    </>
  );
}
