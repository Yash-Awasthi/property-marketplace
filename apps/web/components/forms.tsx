"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { ApiError } from "@/lib/api";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import ui from "./ui.module.css";
import { signInPath } from "./use";

interface FieldProps {
  label: string;
  help?: string;
  fault?: string;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode;
}

export function Field({ label, help, fault, children }: FieldProps) {
  const id = useId();
  const about = [help && `${id}-help`, fault && `${id}-fault`].filter(Boolean).join(" ");
  return (
    <div className={ui.field}>
      <label htmlFor={id}>{label}</label>
      {help && (
        <p id={`${id}-help`} className={ui.help}>
          {help}
        </p>
      )}
      {children({ id, ...(about && { "aria-describedby": about }), ...(fault && { "aria-invalid": true }) })}
      {fault && (
        <p id={`${id}-fault`} className={ui.fault}>
          {fault}
        </p>
      )}
    </div>
  );
}

export function Choices<T extends string>({
  label,
  help,
  value,
  options,
  onChange,
}: {
  label: string;
  help?: string;
  value: T | null;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className={ui.group}>
      <legend>{label}</legend>
      {help && <p className={ui.help}>{help}</p>}
      <div className={ui.choices}>
        {options.map(([key, text]) => (
          <label key={key} className={ui.choice}>
            <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Says what went wrong, moves the reader to it, and gives a number for support. */
export function Problem({ error, lang }: { error: ApiError | null; lang: Language }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) ref.current?.focus();
  }, [error]);
  if (!error) return null;
  const t = pick(lang);
  const fields = Object.values(error.fields);
  return (
    <div ref={ref} role="alert" tabIndex={-1} className={`${ui.note} ${ui.alarm}`}>
      <p>
        <strong>{error.message}</strong>
      </p>
      {fields.length > 0 && (
        <ul>
          {fields.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {error.code === "SIGN_IN" && <a href={signInPath(lang)}>{t("Sign in", "साइन इन करें")}</a>}
      {error.status >= 500 && typeof error.extra.requestId === "string" && (
        <p className={ui.help}>
          {t("Number for support:", "सहायता के लिए नंबर:")} {error.extra.requestId}
        </p>
      )}
    </div>
  );
}

/** Loading, slow and failed states for a part of a page. */
export function Waiting({ error, lang, retry }: { error: ApiError | null; lang: Language; retry: () => void }) {
  const t = pick(lang);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(timer);
  }, []);
  if (error) {
    return (
      <div className={ui.stack}>
        <Problem error={error} lang={lang} />
        {error.code !== "SIGN_IN" && (
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={retry}>
            {t("Try again", "फिर कोशिश करें")}
          </button>
        )}
      </div>
    );
  }
  return (
    <p className={ui.waiting} role="status">
      {slow
        ? t("Still loading. The connection is slow.", "अभी लोड हो रहा है। कनेक्शन धीमा है।")
        : t("Loading", "लोड हो रहा है")}
    </p>
  );
}

export function Badge({ tone, children }: { tone?: "good" | "wait" | "bad"; children: ReactNode }) {
  return (
    <span className={ui.badge} data-tone={tone}>
      {children}
    </span>
  );
}

export const toneOf = (status: string): "good" | "wait" | "bad" | undefined =>
  ["live", "passed", "confirmed", "completed", "ready", "upheld"].includes(status)
    ? "good"
    : ["failed", "removed", "rejected", "no_show"].includes(status)
      ? "bad"
      : ["checking", "pending", "proposed", "paused", "uploading"].includes(status)
        ? "wait"
        : undefined;
