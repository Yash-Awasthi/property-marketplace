"use client";

import { useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { api } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

interface Choice {
  label: string;
  body: object;
  danger?: boolean;
}

/** One reason and the possible decisions. The reason is always kept with the decision. */
export function Decide({
  lang,
  path,
  method = "POST",
  choices,
  done,
  reasonKey = "reason",
  reasonLabel,
}: {
  lang: Language;
  path: string;
  method?: "POST" | "PUT";
  choices: Choice[];
  done: () => void;
  /** Null when the reason was given by the first person. */
  reasonKey?: string | null;
  reasonLabel?: string;
}) {
  const t = pick(lang);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  return (
    <div className={ui.stack}>
      {reasonKey && (
        <Field label={reasonLabel ?? t("Reason", "कारण")}>
          {(field) => (
            <textarea
              {...field}
              style={{ minHeight: 64 }}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
      )}
      <Problem error={error} lang={lang} />
      <div className={ui.row}>
        {choices.map((choice) => (
          <button
            key={choice.label}
            type="button"
            className={`${ui.button} ${choice.danger ? ui.danger : ui.quiet}`}
            disabled={busy || (reasonKey !== null && reason.trim().length < 5)}
            onClick={async () => {
              const body = { ...choice.body, ...(reasonKey && { [reasonKey]: reason.trim() }) };
              const saved = await run(async () => {
                await api(path, { method, body });
                return true;
              });
              if (saved) {
                setReason("");
                done();
              }
            }}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
