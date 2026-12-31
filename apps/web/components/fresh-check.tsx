"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { api } from "@/lib/api";
import { latin } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Field, Problem } from "./forms";
import ui from "./ui.module.css";
import { useAction } from "./use";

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
                  // biome-ignore lint/a11y/noAutofocus: the person has just asked for this code
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  enterKeyHint="done"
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
export function askFresh(): Promise<boolean> {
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
