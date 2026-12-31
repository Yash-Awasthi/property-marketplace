"use client";

import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type ApiError, api, onFreshCheck } from "@/lib/api";
import { duration, latin } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Bones } from "./bones";
import ui from "./ui.module.css";
import { signInPath, useAction } from "./use";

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

/** A code or a passkey, asked for on top of the page before a sensitive change. */
function FreshCheck({ lang, done }: { lang: Language; done: (confirmed: boolean) => void }) {
  const t = pick(lang);
  const dialog = useRef<HTMLDialogElement>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const { busy, error, run } = useAction();
  useEffect(() => dialog.current?.showModal(), []);
  const send = () =>
    run(async () => {
      setSentTo((await api<{ sentTo: string }>("/auth/fresh/codes", { method: "POST" })).sentTo);
    });
  const check = async (event: FormEvent) => {
    event.preventDefault();
    const confirmed = await run(async () => {
      await api("/auth/fresh", { method: "POST", body: { code } });
      return true;
    });
    if (confirmed) done(true);
  };
  const withPasskey = async () => {
    const confirmed = await run(async () => {
      const { startAuthentication } = await import("@simplewebauthn/browser");
      const optionsJSON = await api<Parameters<typeof startAuthentication>[0]["optionsJSON"]>(
        "/auth/fresh/passkey/new",
        {
          method: "POST",
        },
      );
      const answer = await startAuthentication({ optionsJSON }).catch(() => null);
      if (!answer) return false;
      await api("/auth/fresh/passkey", { method: "POST", body: answer });
      return true;
    });
    if (confirmed) done(true);
  };
  return (
    <dialog
      ref={dialog}
      style={{ width: "min(26rem, calc(100% - 2rem))" }}
      aria-labelledby="fresh-title"
      onCancel={(event) => {
        event.preventDefault();
        done(false);
      }}
    >
      <div className={ui.stack}>
        <h2 id="fresh-title">{t("Confirm that it is you", "पुष्टि करें कि यह आप ही हैं")}</h2>
        {sentTo === null ? (
          <button type="button" className={ui.button} disabled={busy} onClick={send}>
            {t("Send me a code", "मुझे कोड भेजें")}
          </button>
        ) : (
          <form className={ui.stack} onSubmit={check}>
            <Field label={t("Code", "कोड")} help={`${t("Sent to", "यहाँ भेजा गया:")} ${sentTo}`}>
              {(field) => (
                <input
                  {...field}
                  className={ui.input}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  value={code}
                  onChange={(event) => setCode(latin(event.target.value).trim())}
                />
              )}
            </Field>
            <button type="submit" className={ui.button} disabled={busy}>
              {t("Confirm", "पुष्टि करें")}
            </button>
          </form>
        )}
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={withPasskey}>
          {t("Use my passkey", "पासकी से पुष्टि करें")}
        </button>
        <Problem error={error} lang={lang} />
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => done(false)}>
          {t("Cancel", "रद्द करें")}
        </button>
      </div>
    </dialog>
  );
}

let asking: Promise<boolean> | undefined;

/** Requests that need the check at the same time share one dialog. */
function askFresh(): Promise<boolean> {
  asking ??= new Promise((resolve) => {
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const done = (confirmed: boolean) => {
      asking = undefined;
      root.unmount();
      host.remove();
      resolve(confirmed);
    };
    root.render(<FreshCheck lang={document.documentElement.lang === "hi" ? "hi" : "en"} done={done} />);
  });
  return asking;
}

onFreshCheck(askFresh);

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
