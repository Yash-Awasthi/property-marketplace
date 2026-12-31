"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { type ApiError, onFreshCheck } from "@/lib/api";
import { duration } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Bones } from "./bones";
import ui from "./ui.module.css";
import { signInPath } from "./use";

interface FieldProps {
  label: string;
  help?: ReactNode;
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

/** The seconds the server asked us to wait, until they have passed. */
function useWait(error: ApiError | null): number {
  const wait = typeof error?.extra.retryAfter === "number" ? error.extra.retryAfter : 0;
  const [passed, setPassed] = useState<ApiError | null>(null);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setPassed(error), wait * 1000);
    return () => clearTimeout(timer);
  }, [error, wait]);
  return passed === error ? 0 : wait;
}

/** These have their own way on, so sending the same thing again is not offered. */
const OWN_WAY = ["SIGN_IN", "RESTRICTED", "APPEAL_ONLY", "CHANGED", "VERSION_NEEDED"];

/** Says what went wrong, moves the reader to it, shows the way on, and gives a number for support. */
export function Problem({ error, lang, retry }: { error: ApiError | null; lang: Language; retry?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const wait = useWait(error);
  useEffect(() => {
    if (error) ref.current?.focus();
  }, [error]);
  if (!error) return null;
  const t = pick(lang);
  const fields = [...new Set(Object.values(error.fields))];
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
      {error.code === "RESTRICTED" && <a href={`/${lang}/appeal`}>{t("See why and appeal", "कारण देखें और अपील करें")}</a>}
      {error.code === "APPEAL_ONLY" && <a href={`/${lang}/appeal`}>{t("Appeal", "अपील करें")}</a>}
      {(error.code === "CHANGED" || error.code === "VERSION_NEEDED") && (
        <>
          <p>{t("There is a newer version.", "साइट का नया संस्करण आ गया है।")}</p>
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => location.reload()}>
            {t("Load the newer version", "नया रूप खोलें")}
          </button>
        </>
      )}
      {typeof error.extra.retryAfter === "number" && (
        <p>
          {wait
            ? t(`You can try again after ${duration(wait, lang)}.`, `${duration(wait, lang)} बाद फिर कोशिश कर सकते हैं।`)
            : t("You can try again now.", "अब फिर कोशिश कर सकते हैं।")}
        </p>
      )}
      {retry && !OWN_WAY.includes(error.code) && (
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={wait > 0} onClick={retry}>
          {t("Try again", "फिर कोशिश करें")}
        </button>
      )}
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
        <Problem error={error} lang={lang} retry={retry} />
      </div>
    );
  }
  return (
    <div className={ui.stack}>
      <p className={slow ? ui.waiting : ui.hidden} role="status">
        {slow
          ? t("Still loading. The connection is slow.", "अभी लोड हो रहा है। कनेक्शन धीमा है।")
          : t("Loading", "लोड हो रहा है")}
      </p>
      <Bones />
    </div>
  );
}

// Without a line the change is refused, as if the person had not confirmed.
onFreshCheck(() => import("./fresh-check").then(({ askFresh }) => askFresh()).catch(() => false));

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
