"use client";

import { type FormEvent, useState } from "react";
import { Field, Problem } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { dayTime, latin } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Me } from "@/lib/types";

interface Used {
  id: string;
  close: "other" | "this" | null;
}

export function Contacts({ lang, me, reload }: { lang: Language; me: Me; reload: () => void }) {
  const t = pick(lang);
  const { busy, error, run, clear } = useAction();
  const [contact, setContact] = useState("");
  const [sent, setSent] = useState<{ id: string; sentTo: string } | null>(null);
  const [code, setCode] = useState("");
  const [used, setUsed] = useState<Used | null>(null);
  const kinds = [
    ["phone", t("Mobile number", "मोबाइल नंबर")],
    ["email", t("Email", "ईमेल")],
  ] as const;

  const restart = () => {
    setSent(null);
    setUsed(null);
    setCode("");
    clear();
  };
  const done = () => {
    restart();
    setContact("");
    reload();
  };
  const ask = async (event: FormEvent) => {
    event.preventDefault();
    const made = await run(() =>
      api<{ id: string; sentTo: string }>("/me/contacts", { method: "POST", body: { contact } }),
    );
    if (made) setSent(made);
  };
  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    const confirmed = await run(async () => {
      try {
        await api(`/me/contacts/changes/${sent!.id}`, { method: "POST", body: { code } });
        return true;
      } catch (problem) {
        if (!(problem instanceof ApiError) || problem.code !== "CONTACT_USED") throw problem;
        setUsed({ id: String(problem.extra.changeId), close: problem.extra.close as Used["close"] });
        return false;
      }
    });
    if (confirmed) done();
  };
  const closeEmpty = async (close: "other" | "this") => {
    const closed = await run(async () => {
      await api(`/me/contacts/changes/${used!.id}/close-empty`, { method: "POST", body: { close } });
      return true;
    });
    if (!closed) return;
    if (close === "this") location.assign(`/${lang}/sign-in`);
    else done();
  };
  const takeBack = async (id: string) => {
    const stopped = await run(async () => {
      await api(`/me/contacts/changes/${id}`, { method: "DELETE" });
      return true;
    });
    if (stopped) reload();
  };

  return (
    <section className={ui.section} id="contacts">
      <h2>{t("Mobile number and email", "मोबाइल नंबर और ईमेल")}</h2>
      <p className={ui.lead}>
        {t(
          "Add both, so that a lost number does not mean a lost account. A change takes effect after 72 hours, and we tell your old contacts, who can stop it.",
          "दोनों जोड़ें, ताकि नंबर खो जाने पर खाता न खोए। बदलाव 72 घंटे बाद लागू होता है, और हम आपके पुराने संपर्कों को बताते हैं, जहाँ से इसे रोका जा सकता है।",
        )}
      </p>
      <ul className={ui.items}>
        {kinds.map(([kind, name]) => {
          const own = me.contacts?.find((item) => item.kind === kind);
          const change = own?.change;
          return (
            <li key={kind}>
              <strong>{name}</strong> {own?.shown || t("Not added", "नहीं जोड़ा")}
              {change && (
                <>
                  <p>
                    {t("Changes to:", "इसमें बदलेगा:")} {change.to}. {t("From:", "कब से:")}{" "}
                    {dayTime(change.waitingUntil, lang)}
                  </p>
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    disabled={busy}
                    onClick={() => takeBack(change.id)}
                  >
                    {t("Do not change", "बदलाव रोकें")}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {used ? (
        <div className={ui.stack}>
          <div className={ui.note} role="status">
            <p>
              {used.close === "other"
                ? t(
                    "Another account uses this contact, and that account is empty. You can close it and move the contact here.",
                    "यह संपर्क एक दूसरे खाते में है, और वह खाता खाली है। आप उसे बंद करके संपर्क यहाँ ला सकते हैं।",
                  )
                : used.close === "this"
                  ? t(
                      "Another account uses this contact, and this account is empty. You can close this one and sign in to the other with that contact.",
                      "यह संपर्क एक दूसरे खाते में है, और यह खाता खाली है। आप इसे बंद करके उस संपर्क से दूसरे खाते में साइन इन कर सकते हैं।",
                    )
                  : t(
                      "Another account uses this contact. Both accounts have something in them, so neither can be closed here. Use another contact.",
                      "यह संपर्क एक दूसरे खाते में है। दोनों खातों में कुछ सामान है, इसलिए यहाँ कोई बंद नहीं हो सकता। दूसरा संपर्क इस्तेमाल करें।",
                    )}
            </p>
          </div>
          <Problem error={error} lang={lang} />
          <div className={ui.row}>
            {used.close && (
              <button
                type="button"
                data-hold=""
                className={`${ui.button} ${ui.danger}`}
                disabled={busy}
                onClick={() => closeEmpty(used.close!)}
              >
                {used.close === "other"
                  ? t("Close the other account", "दूसरा खाता बंद करें")
                  : t("Close this account", "यह खाता बंद करें")}
              </button>
            )}
            <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={restart}>
              {t("Back", "वापस")}
            </button>
          </div>
        </div>
      ) : sent ? (
        <form className={ui.stack} onSubmit={confirm}>
          <Field label={t("Code", "कोड")} help={`${t("Sent to", "यहाँ भेजा गया:")} ${sent.sentTo}`}>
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
                pattern="[0-9]{6}"
                value={code}
                onChange={(event) => setCode(latin(event.target.value).trim())}
              />
            )}
          </Field>
          <Problem error={error} lang={lang} />
          <div className={ui.row}>
            <button type="submit" className={ui.button} disabled={busy}>
              {t("Confirm the new contact", "नए संपर्क की पुष्टि करें")}
            </button>
            <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={restart}>
              {t("Back", "वापस")}
            </button>
          </div>
        </form>
      ) : (
        <form className={ui.stack} onSubmit={ask}>
          <Field
            label={t("New mobile number or email", "नया मोबाइल नंबर या ईमेल")}
            help={t("It takes the place of the one of the same kind.", "यह उसी तरह के पुराने संपर्क की जगह लेगा।")}
            fault={error?.fields.contact}
          >
            {(field) => (
              <input
                {...field}
                className={ui.input}
                required
                maxLength={120}
                enterKeyHint="send"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={contact}
                onChange={(event) => setContact(event.target.value)}
              />
            )}
          </Field>
          <Problem error={error} lang={lang} />
          <div>
            <button type="submit" className={ui.button} disabled={busy}>
              {t("Send a code", "कोड भेजें")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
