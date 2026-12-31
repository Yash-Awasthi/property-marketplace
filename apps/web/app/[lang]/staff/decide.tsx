"use client";

import { createContext, useContext, useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";

interface Choice {
  label: string;
  body: object;
  danger?: boolean;
  disabled?: boolean;
  /** For a decision the server takes without a reason. */
  noReason?: boolean;
}

/** What the list around a decision wants to hear: a refusal that changes it, and news that outlives the row. */
export const Around = createContext<{ refused: (code: string) => void; say: (news: string) => void }>({
  refused: () => {},
  say: () => {},
});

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
  method?: "POST" | "PUT" | "PATCH";
  choices: Choice[];
  // biome-ignore lint/suspicious/noExplicitAny: every route answers in its own shape
  done: (answer?: any) => void;
  /** Null when the reason was given by the first person. */
  reasonKey?: string | null;
  reasonLabel?: string;
}) {
  const t = pick(lang);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  const { refused } = useContext(Around);
  const short = (choice: Choice) => reasonKey !== null && !choice.noReason && reason.trim().length < 5;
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
            disabled={busy || choice.disabled || short(choice)}
            onClick={async () => {
              const body = {
                ...choice.body,
                ...(reasonKey && !choice.noReason && { [reasonKey]: reason.trim() }),
              };
              const saved = await run(async () => {
                try {
                  return { answer: await api(path, { method, body }) };
                } catch (problem) {
                  if (problem instanceof ApiError) refused(problem.code);
                  throw problem;
                }
              });
              if (saved) {
                setReason("");
                done(saved.answer);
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
