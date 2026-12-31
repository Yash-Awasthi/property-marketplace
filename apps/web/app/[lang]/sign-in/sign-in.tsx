"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Field, Problem } from "@/components/forms";
import { Icon } from "@/components/icon";
import { PrivacyNotice } from "@/components/privacy-notice";
import ui from "@/components/ui.module.css";
import { useAction } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { latin } from "@/lib/format";
import { passkeyHere } from "@/lib/passkey-here";
import { pick } from "@/lib/pick";
import { forgetPush } from "@/lib/push-kept";
import type { Language } from "@/lib/site";
import styles from "./sign-in.module.css";

type Step = "contact" | "code" | "details" | "notice";

interface Entered {
  /** A banned person can only appeal and ask for their data. */
  appealOnly: boolean;
  /** The privacy notice has changed since this person last read it. */
  noticeNeeded: boolean;
}

interface Sent {
  by: "whatsapp" | "sms" | "email";
  /** An SMS can still be asked for. */
  smsToo: boolean;
}

/** The question to a passkey ends after five minutes. */
const ASK_AGAIN_MS = 4 * 60_000;

/** A second code asked for at once usually only crosses the first one on its way. */
const AGAIN_S = 30;

/** How the field for the contact reads, by what is open. */
type Words = [en: string, hi: string];
const CONTACT: Record<"both" | "phone" | "email", { type: string; fills: string; label: Words; fault: Words }> = {
  both: {
    type: "text",
    fills: "username",
    label: ["Mobile number or email", "मोबाइल नंबर या ईमेल"],
    fault: ["Enter a 10-digit Indian mobile number or an email address", "10 अंकों का भारतीय मोबाइल नंबर या ईमेल लिखें"],
  },
  phone: {
    type: "tel",
    fills: "tel",
    label: ["Mobile number", "मोबाइल नंबर"],
    fault: ["Enter a 10-digit Indian mobile number", "10 अंकों का भारतीय मोबाइल नंबर लिखें"],
  },
  email: {
    type: "email",
    fills: "email",
    label: ["Email address", "ईमेल पता"],
    fault: ["Enter an email address", "ईमेल पता लिखें"],
  },
};

export function SignIn({
  lang,
  next,
  development,
  ways,
  back,
}: {
  lang: Language;
  next: string;
  /** They were in the middle of something, and go back to it. */
  back?: boolean;
  development: boolean;
  ways: { phone: boolean; email: boolean; whatsapp: boolean };
}) {
  const t = pick(lang);
  const way = CONTACT[ways.phone && ways.email ? "both" : ways.email ? "email" : "phone"];
  const [step, setStep] = useState<Step>("contact");
  const [contact, setContact] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [adult, setAdult] = useState(false);
  const [passkeys, setPasskeys] = useState(false);
  const [offers, setOffers] = useState(0);
  const [sent, setSent] = useState<Sent>({ by: "sms", smsToo: false });
  const [late, setLate] = useState(false);
  const [test, setTest] = useState<string | null>(null);
  /** Seconds until another code can be asked for. */
  const [rest, setRest] = useState(0);
  const { busy, error, run, clear } = useAction();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => setPasskeys("PublicKeyCredential" in window), []);

  // Nobody can tell at once that a person has no WhatsApp, so an SMS is offered after a while.
  useEffect(() => {
    setLate(false);
    if (!sent.smsToo) return;
    const timer = setTimeout(() => setLate(true), 30_000);
    return () => clearTimeout(timer);
  }, [sent]);

  useEffect(() => {
    if (!rest) return;
    const timer = setTimeout(() => setRest(rest - 1), 1000);
    return () => clearTimeout(timer);
  }, [rest]);

  const done = ({ appealOnly, noticeNeeded }: Entered) => {
    forgetPush();
    if (appealOnly) location.replace(`/${lang}/appeal`);
    else if (noticeNeeded) setStep("notice");
    else location.replace(next);
  };

  const ask = async (event?: FormEvent, by?: "sms") => {
    event?.preventDefault();
    // What was typed before the scripts ran is in the field, and not always in the state yet.
    const to = field.current?.value ?? contact;
    const reply = await run(() => api<Sent>("/auth/codes", { method: "POST", body: { contact: to, by } }));
    if (!reply) return;
    setSent(reply);
    setContact(to);
    setCode("");
    setStep("code");
    setRest(AGAIN_S);
    if (development) {
      const { text } = await api<{ text: string | null }>(`/dev/last-text?to=${encodeURIComponent(to)}`).catch(() => ({
        text: null,
      }));
      setTest(text);
    }
  };

  const enter = async (event: FormEvent) => {
    event.preventDefault();
    await run(async () => {
      try {
        const entered = await api<Entered>("/auth/sessions", {
          method: "POST",
          body: { contact, code: code.replace(/\D/g, ""), language: lang, ...(step === "details" && { name, adult }) },
        });
        done(entered);
      } catch (problem) {
        if (step === "code" && problem instanceof ApiError && problem.code === "DETAILS_NEEDED") setStep("details");
        else throw problem;
      }
    });
  };

  // The sixth digit is the last one, however it got here: typed, pasted or filled in by the phone.
  const whole = code.replace(/\D/g, "").length === 6;
  useEffect(() => {
    if (whole && step === "code") form.current?.requestSubmit();
  }, [whole, step]);

  const withPasskey = () =>
    run(async () => {
      const { askPasskey, enterWith } = await import("@/lib/passkey");
      const given = await askPasskey();
      if (given) done(await enterWith<Entered>(given));
      // The question in the field gave way to this one.
      else setOffers((count) => count + 1);
    });

  // Somebody who has a passkey here also finds it among the suggestions of the field.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it hangs on the step and not on what is typed
  useEffect(() => {
    if (step !== "contact" || !passkeyHere()) return;
    let left = false;
    const offer = async () => {
      const { askPasskey, enterWith } = await import("@/lib/passkey");
      const given = left ? null : await askPasskey(true).catch(() => null);
      if (given && !left) await run(async () => done(await enterWith<Entered>(given)));
    };
    void offer();
    const again = setInterval(() => document.visibilityState === "visible" && void offer(), ASK_AGAIN_MS);
    return () => {
      left = true;
      clearInterval(again);
      void import("@/lib/passkey").then(({ stopAsking }) => stopAsking());
    };
  }, [step, offers]);

  return (
    <div className={styles.split}>
      <div className={styles.side}>
        <img
          src="/photos/door-800.avif"
          srcSet="/photos/door-800.avif 800w, /photos/door-1600.avif 1600w"
          sizes="420px"
          width={800}
          height={1000}
          alt=""
        />
        <ul>
          <li>
            <Icon name="lock-key" />
            {t("No password to remember or lose.", "कोई पासवर्ड याद रखने या खोने का झंझट नहीं।")}
          </li>
          <li>
            <Icon name="phone" />
            {t("Nobody on the site sees your number.", "साइट पर आपका नंबर कोई नहीं देखता।")}
          </li>
          <li>
            <Icon name="chat-circle" />
            {t("Only the seller you choose gets your message.", "आपका संदेश केवल चुने हुए विक्रेता को मिलता है।")}
          </li>
        </ul>
      </div>
      <div className={styles.form}>
        <div>
          <h1>{step === "details" ? t("Welcome", "स्वागत है") : t("Sign in", "साइन इन करें")}</h1>
          {step === "contact" && (
            <p className={ui.lead}>
              {back
                ? t("After this you go back to where you were.", "इसके बाद आप वहीं लौटेंगे जहाँ थे।")
                : t("New here? The same step makes your account.", "नए हैं? इसी से आपका खाता भी बन जाता है।")}
            </p>
          )}
        </div>
        {step === "contact" && (
          <form onSubmit={ask}>
            <Field
              label={t(...way.label)}
              help={
                ways.whatsapp
                  ? t(
                      "We send a one-time code by WhatsApp. For a number outside India, begin with + and the country code.",
                      "हम WhatsApp पर एक बार का कोड भेजेंगे। भारत के बाहर के नंबर की शुरुआत + और देश के कोड से करें।",
                    )
                  : t("We send a one-time code. There is no password.", "हम एक बार का कोड भेजेंगे। पासवर्ड की ज़रूरत नहीं।")
              }
              fault={error?.fields.contact && t(...way.fault)}
            >
              {(props) => (
                <input
                  {...props}
                  ref={field}
                  className={ui.input}
                  required
                  type={way.type}
                  autoComplete={`${way.fills} webauthn`}
                  enterKeyHint="send"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={contact}
                  onChange={(event) => setContact(event.target.value)}
                />
              )}
            </Field>
            {!error?.fields.contact && <Problem error={error} lang={lang} />}
            <button type="submit" className={ui.button} disabled={busy}>
              {busy ? t("Sending", "भेजा जा रहा है") : t("Send the code", "कोड भेजें")}
            </button>
            {passkeys && (
              <>
                <span className={styles.or}>{t("or", "या")}</span>
                <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={withPasskey}>
                  <Icon name="fingerprint" />
                  {t("Use a passkey", "पासकी से साइन इन करें")}
                </button>
              </>
            )}
            <p className={ui.help}>
              {t("By signing in you accept the", "साइन इन करके आप मानते हैं:")}{" "}
              <a href={`/${lang}/legal/terms`}>{t("terms", "शर्तें")}</a> {t("and have read the", "और पढ़ चुके हैं:")}{" "}
              <a href={`/${lang}/legal/privacy`}>{t("privacy notice", "निजता सूचना")}</a>.
            </p>
          </form>
        )}
        {step === "notice" && (
          <PrivacyNotice lang={lang} agreed={() => location.replace(next)} left={() => setStep("contact")} />
        )}
        {(step === "code" || step === "details") && (
          <form ref={form} onSubmit={enter}>
            {step === "code" ? (
              <>
                <Field
                  label={t("6-digit code", "6 अंकों का कोड")}
                  help={t(
                    `Sent to ${contact}. It works for 5 minutes, in this browser. Never read it out to anyone.`,
                    `${contact} पर भेजा गया। 5 मिनट तक, इसी ब्राउज़र में चलेगा। किसी को न बताएँ।`,
                  )}
                >
                  {(field) => (
                    <input
                      {...field}
                      className={styles.code}
                      // biome-ignore lint/a11y/noAutofocus: the person has just asked for this code
                      autoFocus
                      required
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      enterKeyHint="done"
                      pattern="[0-9 ]{6,7}"
                      placeholder="000000"
                      value={code}
                      onChange={(event) =>
                        setCode(
                          latin(event.target.value)
                            .replace(/[^\d ]/g, "")
                            .slice(0, 7),
                        )
                      }
                    />
                  )}
                </Field>
                {sent.by === "whatsapp" && <p>{t("Look in WhatsApp.", "WhatsApp में देखें।")}</p>}
                {late && (
                  <button
                    type="button"
                    className={`${ui.button} ${ui.quiet}`}
                    disabled={busy}
                    onClick={() => ask(undefined, "sms")}
                  >
                    {t("Nothing came? Send it by SMS", "नहीं आया? SMS से भेजें")}
                  </button>
                )}
                {test && (
                  <p className={ui.note}>
                    <strong>{t("Development copy:", "विकास प्रति:")}</strong> {test}
                  </p>
                )}
              </>
            ) : (
              <>
                <Field
                  label={t("Your name", "आपका नाम")}
                  help={t("People you write to will see it.", "जिन्हें आप लिखेंगे, उन्हें यह दिखेगा।")}
                >
                  {(field) => (
                    <input
                      {...field}
                      className={ui.input}
                      // biome-ignore lint/a11y/noAutofocus: this field replaces the one just used
                      autoFocus
                      required
                      maxLength={80}
                      autoComplete="name"
                      enterKeyHint="done"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  )}
                </Field>
                <label className={ui.tick}>
                  <input
                    type="checkbox"
                    required
                    checked={adult}
                    onChange={(event) => setAdult(event.target.checked)}
                  />
                  <span>{t("I am 18 or over.", "मेरी उम्र 18 साल या अधिक है।")}</span>
                </label>
              </>
            )}
            <Problem error={error} lang={lang} />
            <button type="submit" className={ui.button} disabled={busy}>
              {step === "code" ? t("Continue", "आगे बढ़ें") : t("Create my account", "मेरा खाता बनाएँ")}
            </button>
            {step === "code" && (
              <div className={styles.ways}>
                <button type="button" disabled={busy || rest > 0} onClick={() => ask()}>
                  {rest
                    ? t(`Send a new code in ${rest} s`, `${rest} सेकंड में नया कोड भेज सकते हैं`)
                    : t("Send a new code", "नया कोड भेजें")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clear();
                    setStep("contact");
                  }}
                >
                  {contact.includes("@") ? t("Change the address", "पता बदलें") : t("Change the number", "नंबर बदलें")}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
