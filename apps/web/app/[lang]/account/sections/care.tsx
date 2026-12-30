"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Badge, Choices, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { When } from "@/components/when";
import { api } from "@/lib/api";
import { dayTime, fieldTime, typedTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { CARE_TOPICS, careTopic, pick } from "@/lib/text";
import type { SectionProps } from "../section";
import { useShown } from "./more";

interface Question {
  number: number;
  kind: "write" | "call";
  topic: string;
  subject: string;
  state: "open" | "answered" | "closed";
  callAt: string | null;
  createdAt: string;
}
interface List {
  items: Question[];
  mayCall: boolean;
  hours: { from: number; to: number; days: number };
}

function State({ lang, item }: { lang: Language; item: Question }) {
  const t = pick(lang);
  if (item.state === "closed") return <Badge>{t("Closed", "बंद")}</Badge>;
  if (item.state === "answered") return <Badge tone="good">{t("Answered", "जवाब मिला")}</Badge>;
  return <Badge tone="wait">{item.callAt ? t("We will call", "हम कॉल करेंगे") : t("With us", "हमारे पास")}</Badge>;
}

export function Care({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<List>("/me/care");
  const { shown, more } = useShown(lang, data?.items);
  return (
    <>
      <h1>{t("Customer care", "ग्राहक सेवा")}</h1>
      <p className={ui.lead}>
        {t("The most common questions are answered on the", "आम सवालों के जवाब यहाँ हैं:")}{" "}
        <a href={`/${lang}/help`}>{t("help page", "मदद का पेज")}</a>.{" "}
        {t("To report a person or a listing, use", "किसी व्यक्ति या लिस्टिंग की शिकायत के लिए")}{" "}
        <a href={`/${lang}/report`}>{t("Report a problem", "शिकायत करें")}</a>.
      </p>
      {!data && <Waiting error={error} lang={lang} retry={reload} />}
      {data && <Ask lang={lang} list={data} done={reload} />}
      {data && data.items.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Your questions", "आपके सवाल")}</h2>
          <ul className={ui.items}>
            {shown.map((item) => (
              <li key={item.number}>
                <div className={`${ui.row} ${ui.between}`}>
                  <a href={`/${lang}/account/care/${item.number}`}>
                    <strong>
                      {item.number}, {item.subject}
                    </strong>
                  </a>
                  <State lang={lang} item={item} />
                </div>
                <p className={ui.help}>
                  {careTopic(lang, item.topic)}, {dayTime(item.callAt ?? item.createdAt, lang)}
                </p>
              </li>
            ))}
          </ul>
          {more}
        </section>
      )}
    </>
  );
}

function Ask({ lang, list, done }: { lang: Language; list: List; done: () => void }) {
  const t = pick(lang);
  const [kind, setKind] = useState<Question["kind"]>("write");
  const [topic, setTopic] = useState("listing");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [when, setWhen] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  // Another page of the account may say what the question is about.
  useEffect(() => {
    const given = new URLSearchParams(location.search);
    const about = given.get("topic");
    if (about && about in CARE_TOPICS) setTopic(about);
    setSubject((given.get("subject") ?? "").slice(0, 120));
  }, []);
  const { busy, error, run } = useAction();
  const { from, to, days } = list.hours;
  const calling = kind === "call";
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const made = await run(() =>
      api<{ number: number }>("/me/care", {
        method: "POST",
        body: { kind, topic, subject, ...(calling ? { callAt: typedTime(when) } : { body }) },
      }),
    );
    if (!made) return;
    setSent(made.number);
    setSubject("");
    setBody("");
    setWhen("");
    done();
  };
  return (
    <section className={ui.section}>
      <h2>{t("Ask us", "हमसे पूछें")}</h2>
      {sent !== null && (
        <p className={`${ui.note} ${ui.good}`} role="status">
          {t(
            `Sent. The number of your question is ${sent}. You get a notice when we answer.`,
            `भेज दिया। आपके सवाल का नंबर ${sent} है। जवाब मिलने पर आपको सूचना मिलेगी।`,
          )}
        </p>
      )}
      <form className={ui.stack} onSubmit={send}>
        {list.mayCall && (
          <Choices
            label={t("How shall we answer?", "हम कैसे जवाब दें?")}
            value={kind}
            options={
              [
                ["write", t("In writing, here", "यहीं लिखकर")],
                ["call", t("Call me", "मुझे कॉल करें")],
              ] as const
            }
            onChange={setKind}
          />
        )}
        <Field label={t("About", "किस बारे में")}>
          {(field) => (
            <select {...field} value={topic} onChange={(event) => setTopic(event.target.value)}>
              {Object.keys(CARE_TOPICS).map((key) => (
                <option key={key} value={key}>
                  {careTopic(lang, key)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t("In a few words", "कुछ शब्दों में")} fault={error?.fields.subject}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              required
              minLength={5}
              maxLength={120}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          )}
        </Field>
        {calling ? (
          <Field
            label={t("When shall we call?", "हम कब कॉल करें?")}
            help={t(
              `Between ${from}:00 and ${to}:00 in India time, in the next ${days} days. We call the number of your account.`,
              `अगले ${days} दिनों में, भारतीय समय ${from}:00 से ${to}:00 के बीच। हम आपके खाते के नंबर पर कॉल करेंगे।`,
            )}
            fault={error?.fields.callAt}
          >
            {(field) => (
              <When
                lang={lang}
                {...field}
                className={ui.input}
                type="datetime-local"
                required
                min={fieldTime(new Date())}
                value={when}
                onChange={(event) => setWhen(event.target.value)}
              />
            )}
          </Field>
        ) : (
          <Field
            label={t("Your question", "आपका सवाल")}
            help={t("Never write a password, a code or a card number.", "पासवर्ड, कोड या कार्ड नंबर कभी न लिखें।")}
            fault={error?.fields.body}
          >
            {(field) => (
              <textarea
                {...field}
                required
                minLength={2}
                maxLength={3000}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            )}
          </Field>
        )}
        <Problem error={error} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {calling ? t("Ask for the call", "कॉल माँगें") : t("Send", "भेजें")}
        </button>
      </form>
    </section>
  );
}

interface Full extends Question {
  messages: { id: string; body: string; fromStaff: boolean; createdAt: string }[];
}

export function OneQuestion({ lang, id }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Full>(`/me/care/${encodeURIComponent(id)}`);
  const [body, setBody] = useState("");
  const { busy, error: fault, run } = useAction();
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const post = (path: string, sent: object) =>
    run(async () => {
      await api(`/me/care/${data.number}/${path}`, { method: "POST", body: sent });
      setBody("");
      reload();
    });
  return (
    <>
      <p>
        <a href={`/${lang}/account/care`}>{t("All questions", "सभी सवाल")}</a>
      </p>
      <div className={`${ui.row} ${ui.between}`}>
        <h1>{data.subject}</h1>
        <State lang={lang} item={data} />
      </div>
      <p className={ui.lead}>
        {t(`Number ${data.number}`, `नंबर ${data.number}`)}, {careTopic(lang, data.topic)}
      </p>
      {data.callAt && data.state === "open" && (
        <p className={ui.note}>
          {t("We call you", "हम आपको कॉल करेंगे:")} {dayTime(data.callAt, lang)}
        </p>
      )}
      <ul className={ui.items}>
        {data.messages.map((message) => (
          <li key={message.id}>
            <p>
              <strong>{message.fromStaff ? t("Customer care", "ग्राहक सेवा") : t("You", "आप")}</strong>{" "}
              <span className={ui.help}>{dayTime(message.createdAt, lang)}</span>
            </p>
            <p style={{ whiteSpace: "pre-wrap" }}>{message.body}</p>
          </li>
        ))}
      </ul>
      <Problem error={fault} lang={lang} />
      {data.state !== "closed" && (
        <section className={ui.section}>
          {data.kind === "write" && (
            <form
              className={ui.stack}
              onSubmit={(event) => {
                event.preventDefault();
                void post("messages", { body });
              }}
            >
              <Field label={t("Write more", "और लिखें")}>
                {(field) => (
                  <textarea
                    {...field}
                    required
                    minLength={2}
                    maxLength={3000}
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                  />
                )}
              </Field>
              <button type="submit" className={ui.button} disabled={busy}>
                {t("Send", "भेजें")}
              </button>
            </form>
          )}
          <button
            type="button"
            className={`${ui.button} ${ui.quiet}`}
            disabled={busy}
            onClick={() => post("close", {})}
          >
            {data.kind === "call"
              ? t("I need no call any more", "अब कॉल की ज़रूरत नहीं")
              : t("This is settled", "यह सुलझ गया")}
          </button>
        </section>
      )}
    </>
  );
}
