"use client";

import { type FormEvent, type ReactNode, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime, fieldTime, typedTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "./decide";

const HOUR = 3_600_000;
const toneFor = (due: string) => (new Date(due).getTime() < Date.now() + HOUR ? "bad" : "wait");

type Form = Record<string, string>;
function useForm(lang: Language, first: Form) {
  const t = pick(lang);
  const [form, setForm] = useState(first);
  const set = (key: string, value: string) => setForm((old) => ({ ...old, [key]: value }));
  const text = (key: string, label: string, more: { type?: string; required?: boolean; help?: string } = {}) => (
    <Field label={label} help={more.help}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          type={more.type ?? "text"}
          step="any"
          required={more.required ?? true}
          value={form[key] ?? ""}
          onChange={(event) => set(key, event.target.value)}
        />
      )}
    </Field>
  );
  const long = (key: string, label: string, required = true) => (
    <Field label={label}>
      {(props) => (
        <textarea
          {...props}
          required={required}
          value={form[key] ?? ""}
          onChange={(event) => set(key, event.target.value)}
        />
      )}
    </Field>
  );
  const choose = (key: string, label: string, options: [string, string][]) => (
    <Field label={label}>
      {(props) => (
        <select {...props} value={form[key]} onChange={(event) => set(key, event.target.value)}>
          {options.map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  const moment = (key: string, label: string, required = true) =>
    text(key, label, { type: "datetime-local", required, help: t("In India time", "भारतीय समय में") });
  const tick = (key: string, label: string) => (
    <label className={ui.tick}>
      <input
        type="checkbox"
        checked={form[key] === "yes"}
        onChange={(event) => set(key, event.target.checked ? "yes" : "")}
      />
      <span>{label}</span>
    </label>
  );
  return { form, setForm, text, moment, long, choose, tick };
}

interface DataRequest {
  id: string;
  accountId: string;
  kind: string;
  details: { text?: string; field?: string; value?: string } | null;
  dueAt: string;
}

export function DataRequestRow({ lang, row, done }: { lang: Language; row: DataRequest; done: () => void }) {
  const t = pick(lang);
  const correction = row.kind === "correct";
  const { field, value, text } = row.details ?? {};
  const fields: Record<string, string> = {
    name: t("Name", "नाम"),
    rera_agent_number: t("RERA agent number", "रेरा एजेंट नंबर"),
    business_number: t("Business number", "व्यवसाय नंबर"),
  };
  return (
    <>
      <h2>{correction ? t("Correct data", "डेटा सुधारें") : t("Name a nominee", "नामित व्यक्ति रखें")}</h2>
      <dl className={ui.facts}>
        {(
          [
            [t("Account", "खाता"), row.accountId],
            [t("What to correct", "क्या सुधारना है"), field && (fields[field] ?? field)],
            [t("Right value", "सही जानकारी"), value],
            [t("Details", "जानकारी"), text],
            [t("Due", "अंतिम तारीख"), row.dueAt && dayTime(row.dueAt, lang)],
          ] as const
        ).map(
          ([name, said]) =>
            said && (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{said}</dd>
              </div>
            ),
        )}
      </dl>
      <Decide
        lang={lang}
        path={`/staff/data-requests/${row.id}/complete`}
        done={done}
        choices={
          correction
            ? [
                // A request from before the field was asked for can only be refused.
                ...(field && value
                  ? [{ label: t("Apply the correction", "सुधार लागू करें"), body: { result: "applied" } }]
                  : []),
                { label: t("Refuse", "मना करें"), body: { result: "refused" }, danger: true },
              ]
            : [{ label: t("Done", "पूरा हुआ"), body: {} }]
        }
      />
    </>
  );
}

interface Order {
  id: string;
  number: number;
  kind: string;
  authority: string;
  reference: string;
  demand: string;
  subjectType: string;
  subjectId: string | null;
  secret: boolean;
  receivedAt: string;
  dueAt: string;
  action: string | null;
  outcome: string | null;
  liftReference: string | null;
  liftedAt: string | null;
  holds: { accountId: string; name: string }[];
}

export function Orders({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [all, setAll] = useState(false);
  const { data, error, reload } = useLoad<{ items: Order[] }>(`/staff/orders?all=${all}`);
  const { form, setForm, text, moment, long, choose, tick } = useForm(lang, {
    kind: "court",
    subjectType: "offer",
    keepSafe: "yes",
    receivedAt: fieldTime(new Date()),
    hours: "3",
  });
  const { busy, error: fault, run } = useAction();
  const kinds: [string, string][] = [
    ["court", t("Court", "अदालत")],
    ["government", t("Government", "सरकार")],
    ["police", t("Police", "पुलिस")],
    ["regulator", t("Regulator", "नियामक")],
  ];
  const subjects: [string, string][] = [
    ["offer", t("Offer", "प्रस्ताव")],
    ["media", t("One photo or video", "एक फ़ोटो या वीडियो")],
    ["property", t("Property, with every offer", "संपत्ति, सभी प्रस्तावों सहित")],
    ["account", t("Account", "खाता")],
    ["conversation", t("Chat", "बातचीत")],
    ["review", t("Review of a seller", "विक्रेता की समीक्षा")],
    ["locality_review", t("Review of a place", "इलाके की समीक्षा")],
    ["other", t("Something else", "कुछ और")],
  ];
  const actions: Record<string, string> = {
    removed: t("Removed", "हटाया गया"),
    information_given: t("Information given", "जानकारी दी गई"),
    kept_safe: t("Records kept", "रिकॉर्ड सुरक्षित रखा गया"),
    refused: t("Refused", "मना किया गया"),
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      await api("/staff/orders", {
        method: "POST",
        body: {
          kind: form.kind,
          authority: form.authority,
          reference: form.reference,
          demand: form.demand,
          subjectType: form.subjectType,
          subjectId: form.subjectType === "other" ? null : form.subjectId?.trim(),
          secret: form.secret === "yes",
          keepSafe: form.keepSafe === "yes",
          receivedAt: typedTime(form.receivedAt!),
          hours: Number(form.hours),
        },
      });
      setForm((old) => ({ ...old, authority: "", reference: "", demand: "", subjectId: "", secret: "" }));
      reload();
    });
  };
  return (
    <>
      <p className={ui.lead}>
        {t(
          "Without a time in the order, three hours count from when it reached us. Ask the lawyer if anything is unclear.",
          "आदेश में समय न हो तो मिलने के समय से तीन घंटे गिने जाते हैं। कुछ साफ़ न हो तो वकील से पूछें।",
        )}
      </p>
      <label className={ui.tick}>
        <input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} />
        <span>{t("Show finished orders too", "पूरे हो चुके आदेश भी दिखाएँ")}</span>
      </label>
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <ul className={ui.items}>
          {data.items.length === 0 && <li>{t("No order is waiting.", "कोई आदेश बाकी नहीं है।")}</li>}
          {data.items.map((order) => (
            <li key={order.id}>
              <div className={`${ui.row} ${ui.between}`}>
                <h2>
                  {order.number}, {order.authority}
                </h2>
                {order.action ? (
                  <Badge tone="good">{actions[order.action]}</Badge>
                ) : (
                  <Badge tone={toneFor(order.dueAt)}>
                    {t("Act by", "इस समय तक")} {dayTime(order.dueAt, lang)}
                  </Badge>
                )}
              </div>
              <p>
                {Object.fromEntries(kinds)[order.kind]}, {order.reference}.{" "}
                {order.secret && <strong>{t("Do not tell the person.", "व्यक्ति को न बताएँ।")}</strong>}
              </p>
              <p>{order.demand}</p>
              <p className={ui.help}>
                {Object.fromEntries(subjects)[order.subjectType]} {order.subjectId}
              </p>
              {order.outcome && <p>{order.outcome}</p>}
              {order.holds.map((hold) => (
                <Hold key={hold.accountId} lang={lang} order={order.id} hold={hold} done={reload} />
              ))}
              {order.liftedAt && (
                <p>
                  {t("Lifted by", "समाप्त, आदेश")} {order.liftReference}, {dayTime(order.liftedAt, lang)}
                </p>
              )}
              {order.action === "removed" && !order.liftedAt && <Lift lang={lang} order={order.id} />}
              {!order.action && (
                <Decide
                  lang={lang}
                  path={`/staff/orders/${order.id}/decision`}
                  done={reload}
                  reasonKey="outcome"
                  reasonLabel={t("What was done (recorded)", "क्या किया गया (दर्ज होगा)")}
                  choices={[
                    ...(["offer", "media", "property", "review", "locality_review"].includes(order.subjectType)
                      ? [{ label: t("Remove it", "इसे हटाएँ"), body: { action: "removed" }, danger: true }]
                      : []),
                    { label: t("Information was given", "जानकारी दे दी"), body: { action: "information_given" } },
                    { label: t("Records are kept", "रिकॉर्ड सुरक्षित है"), body: { action: "kept_safe" } },
                    { label: t("Refuse", "मना करें"), body: { action: "refused" }, danger: true },
                  ]}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <h2>{t("Record an order", "आदेश दर्ज करें")}</h2>
      <form className={ui.stack} onSubmit={save}>
        <div className={ui.two}>
          {choose("kind", t("Sent by", "किसने भेजा"), kinds)}
          {text("authority", t("Name of the court or office", "अदालत या कार्यालय का नाम"))}
          {text("reference", t("Case or letter number", "केस या पत्र नंबर"))}
          {moment("receivedAt", t("Reached us at", "हमें कब मिला"))}
          {text("hours", t("Hours allowed", "कितने घंटे मिले"), { type: "number" })}
          {choose("subjectType", t("About", "किस बारे में"), subjects)}
          {form.subjectType !== "other" && text("subjectId", t("Its id", "उसकी आईडी"))}
        </div>
        {long("demand", t("What it asks for", "क्या माँगा गया है"))}
        {tick("keepSafe", t("Stop deletion of these people’s records", "इन लोगों का रिकॉर्ड मिटने से रोकें"))}
        {tick("secret", t("The order forbids telling the person", "आदेश व्यक्ति को बताने से मना करता है"))}
        <Problem error={fault} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Save the order", "आदेश सहेजें")}
        </button>
      </form>
    </>
  );
}

/** What the order removed stays blocked until an administrator approves this. */
function Lift({ lang, order }: { lang: Language; order: string }) {
  const t = pick(lang);
  const [reference, setReference] = useState("");
  const [asked, setAsked] = useState(false);
  if (asked) {
    return (
      <p role="status">{t("Asked. An administrator has to approve it.", "अनुरोध भेजा गया। प्रशासक की मंज़ूरी चाहिए।")}</p>
    );
  }
  return (
    <details>
      <summary>{t("Lift this order", "इस आदेश को समाप्त करें")}</summary>
      <Field label={t("Number of the new order", "नए आदेश का नंबर")}>
        {(props) => (
          <input
            {...props}
            className={ui.input}
            maxLength={200}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        )}
      </Field>
      <Decide
        lang={lang}
        path={`/staff/orders/${order}/lift`}
        done={() => setAsked(true)}
        choices={[
          {
            label: t("Ask to lift it", "समाप्त करने का अनुरोध करें"),
            body: { reference: reference.trim() },
            disabled: !reference.trim(),
          },
        ]}
      />
    </details>
  );
}

function Hold(props: { lang: Language; order: string; hold: { accountId: string; name: string }; done: () => void }) {
  const t = pick(props.lang);
  const { busy, error, run } = useAction();
  return (
    <>
      <div className={`${ui.row} ${ui.between}`}>
        <span>{t(`Records of ${props.hold.name} are kept`, `${props.hold.name} का रिकॉर्ड सुरक्षित है`)}</span>
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api(`/staff/orders/${props.order}/holds/${props.hold.accountId}`, { method: "DELETE" });
              props.done();
            })
          }
        >
          {t("End the hold", "रोक हटाएँ")}
        </button>
      </div>
      <Problem error={error} lang={props.lang} />
    </>
  );
}

interface Incident {
  id: string;
  number: number;
  title: string;
  whatHappened: string;
  severity: string;
  personalData: boolean;
  noticedAt: string;
  certInDue: string;
  certInToldAt: string | null;
  boardDue: string;
  boardToldAt: string | null;
  boardReportAt: string | null;
  messageEn: string | null;
  messageHi: string | null;
  tellPeopleAt: string | null;
  closedAt: string | null;
  lessons: string | null;
  people: number;
  told: number;
}

export function Incidents({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Incident[] }>("/staff/incidents");
  const { form, setForm, text, moment, long, choose, tick } = useForm(lang, {
    severity: "medium",
    personalData: "yes",
    noticedAt: fieldTime(new Date()),
  });
  const { busy, error: fault, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      await api("/staff/incidents", {
        method: "POST",
        body: {
          title: form.title,
          whatHappened: form.whatHappened,
          severity: form.severity,
          personalData: form.personalData === "yes",
          noticedAt: typedTime(form.noticedAt!),
        },
      });
      setForm((old) => ({ ...old, title: "", whatHappened: "" }));
      reload();
    });
  };
  return (
    <>
      <p className={ui.lead}>
        {t(
          "Send the reports to CERT-In and the Data Protection Board yourself, then write here when and with which number.",
          "CERT-In और डेटा संरक्षण बोर्ड को रिपोर्ट खुद भेजें, फिर यहाँ समय और नंबर लिखें।",
        )}
      </p>
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <ul className={ui.items}>
          {data.items.length === 0 && <li>{t("No incident is recorded.", "कोई घटना दर्ज नहीं है।")}</li>}
          {data.items.map((incident) => (
            <li key={incident.id}>
              <IncidentRow key={String(incident.tellPeopleAt)} lang={lang} incident={incident} done={reload} />
            </li>
          ))}
        </ul>
      )}
      <h2>{t("Open an incident", "घटना दर्ज करें")}</h2>
      <form className={ui.stack} onSubmit={save}>
        {text("title", t("Short name", "छोटा नाम"))}
        {long("whatHappened", t("What is known so far", "अब तक क्या पता है"))}
        <div className={ui.two}>
          {moment("noticedAt", t("Noticed at", "कब पता चला"))}
          {choose("severity", t("How serious", "कितनी गंभीर"), [
            ["low", t("Low", "कम")],
            ["medium", t("Medium", "मध्यम")],
            ["high", t("High", "ज़्यादा")],
          ])}
        </div>
        {tick("personalData", t("Personal data may be affected", "निजी डेटा प्रभावित हो सकता है"))}
        <Problem error={fault} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Save the incident", "घटना सहेजें")}
        </button>
      </form>
    </>
  );
}

function IncidentRow({ lang, incident, done }: { lang: Language; incident: Incident; done: () => void }) {
  const t = pick(lang);
  const { form, text, moment, long } = useForm(lang, {
    messageEn: incident.messageEn ?? "",
    messageHi: incident.messageHi ?? "",
  });
  const { busy, error, run } = useAction();
  const path = `/staff/incidents/${incident.id}`;
  const send = (method: "POST" | "PATCH", end: string, body: object) => () =>
    run(async () => {
      await api(`${path}${end}`, { method, body });
      done();
    });
  const button = (label: string, action: () => void, disabled = false): ReactNode => (
    <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy || disabled} onClick={action}>
      {label}
    </button>
  );
  const now = () => new Date().toISOString();
  /** People are sent the saved words, so nothing is sent while the boxes say something else. */
  const unsaved =
    form.messageEn!.trim() !== (incident.messageEn ?? "") || form.messageHi!.trim() !== (incident.messageHi ?? "");
  const report = (name: string, due: string, at: string | null) =>
    at ? (
      <Badge tone="good">
        {name}: {dayTime(at, lang)}
      </Badge>
    ) : (
      <Badge tone={toneFor(due)}>
        {name}: {t("by", "इस समय तक")} {dayTime(due, lang)}
      </Badge>
    );
  return (
    <>
      <h2>
        {incident.number}, {incident.title}
      </h2>
      <div className={ui.row}>
        {report("CERT-In", incident.certInDue, incident.certInToldAt)}
        {incident.personalData && report(t("Board", "बोर्ड"), incident.boardDue, incident.boardReportAt)}
        {incident.boardToldAt && (
          <Badge tone="good">
            {t("Board, first message", "बोर्ड, पहला संदेश")}: {dayTime(incident.boardToldAt, lang)}
          </Badge>
        )}
        <Badge tone={incident.tellPeopleAt ? "good" : undefined}>
          {t(`${incident.told} of ${incident.people} people told`, `${incident.people} में से ${incident.told} को बताया`)}
        </Badge>
      </div>
      <p>{incident.whatHappened}</p>
      {incident.closedAt ? (
        <p>{incident.lessons}</p>
      ) : (
        <details>
          <summary>{t("Work on this incident", "इस घटना पर काम करें")}</summary>
          <div className={ui.stack}>
            {!incident.certInToldAt && (
              <>
                {text("certIn", t("CERT-In reference", "CERT-In नंबर"), { required: false })}
                {button(
                  t("CERT-In was told now", "CERT-In को अभी बताया"),
                  send("PATCH", "", { certInToldAt: now(), certInReference: form.certIn }),
                  !form.certIn?.trim(),
                )}
              </>
            )}
            {incident.personalData &&
              !incident.boardToldAt &&
              button(t("The Board was told now", "बोर्ड को अभी बताया"), () =>
                send("PATCH", "", { boardToldAt: now() })(),
              )}
            {incident.personalData && !incident.boardReportAt && (
              <>
                {text("board", t("Board reference", "बोर्ड नंबर"), { required: false })}
                {button(
                  t("The full report went to the Board now", "पूरी रिपोर्ट बोर्ड को अभी भेजी"),
                  send("PATCH", "", { boardReportAt: now(), boardReference: form.board }),
                  !form.board?.trim(),
                )}
              </>
            )}
            {!incident.tellPeopleAt && (
              <>
                {long("messageEn", t("Message to people, in English", "लोगों को संदेश, अंग्रेज़ी में"), false)}
                {long("messageHi", t("Message to people, in Hindi", "लोगों को संदेश, हिंदी में"), false)}
                {button(
                  t("Save the message", "संदेश सहेजें"),
                  send("PATCH", "", { messageEn: form.messageEn, messageHi: form.messageHi }),
                )}
                <div className={ui.two}>
                  {moment("from", t("Signed in from", "साइन इन, कब से"), false)}
                  {moment("to", t("Until", "कब तक"), false)}
                </div>
                {button(
                  t("Add everyone signed in then", "उस समय साइन इन सभी को जोड़ें"),
                  () => send("POST", "/people", { from: typedTime(form.from!), to: typedTime(form.to!) })(),
                  !form.from || !form.to,
                )}
                {text("ids", t("Or account ids, with commas", "या खातों की आईडी, कॉमा के साथ"), { required: false })}
                {button(
                  t("Add these accounts", "ये खाते जोड़ें"),
                  () =>
                    send("POST", "/people", {
                      accountIds: form
                        .ids!.split(",")
                        .map((id) => id.trim())
                        .filter(Boolean),
                    })(),
                  !form.ids?.trim(),
                )}
                {unsaved && incident.people > 0 && (
                  <p className={ui.help}>
                    {t("Save the message before you tell people.", "लोगों को बताने से पहले संदेश सहेजें।")}
                  </p>
                )}
                <button
                  type="button"
                  className={ui.button}
                  disabled={busy || unsaved || !incident.people || !incident.messageEn || !incident.messageHi}
                  onClick={send("POST", "/tell", {})}
                >
                  {t(`Tell ${incident.people} people now`, `${incident.people} लोगों को अभी बताएँ`)}
                </button>
              </>
            )}
            <Problem error={error} lang={lang} />
            <Decide
              lang={lang}
              path={`${path}/close`}
              done={done}
              reasonKey="lessons"
              reasonLabel={t("What changes so it does not happen again", "दोबारा न हो, इसके लिए क्या बदलेगा")}
              choices={[{ label: t("Close the incident", "घटना बंद करें"), body: {} }]}
            />
          </div>
        </details>
      )}
    </>
  );
}

interface SecurityEvent {
  id: string;
  kind: string;
  address: string | null;
  device: string | null;
  recordedAt: string;
}

export function SecurityLog({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { form, text } = useForm(lang, {});
  /** `asked` belongs to the list on the page, whatever is typed in the form since. */
  const [log, setLog] = useState<{ asked: object; items: SecurityEvent[]; next: string | null } | null>(null);
  const { busy, error, run } = useAction();
  const load = (asked: object, before: SecurityEvent[] = [], next?: string) =>
    run(async () => {
      const body = { ...asked, ...(next && { before: next }) };
      const page = await api<{ items: SecurityEvent[]; next: string | null }>("/staff/security-events", {
        method: "POST",
        body,
      });
      setLog({ asked, items: [...before, ...page.items], next: page.next });
    });
  const names: Record<string, string> = {
    sign_in: t("Signed in", "साइन इन"),
    sign_out: t("Signed out", "साइन आउट"),
    code_wrong: t("Wrong code", "गलत कोड"),
    staff_refused: t("Staff page refused", "कर्मचारी पेज से मना"),
    paper_opened: t("Opened someone’s paper", "किसी का कागज़ खोला"),
    data_downloaded: t("Downloaded their data", "अपना डेटा डाउनलोड किया"),
    passkey_added: t("Added a passkey", "पासकी जोड़ी"),
    passkey_removed: t("Removed a passkey", "पासकी हटाई"),
    account_deleted: t("Deleted the account", "खाता मिटाया"),
    nominee_read: t("Read a nominee", "नामित व्यक्ति देखा"),
  };
  return (
    <>
      <form
        className={ui.stack}
        onSubmit={(event) => {
          event.preventDefault();
          void load({ accountId: form.accountId?.trim(), reason: form.reason });
        }}
      >
        <div className={ui.two}>
          {text("accountId", t("Account id", "खाते की आईडी"))}
          {text("reason", t("Reason (recorded)", "कारण (दर्ज होगा)"))}
        </div>
        <Problem error={error} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Show a year of events", "एक साल की घटनाएँ दिखाएँ")}
        </button>
      </form>
      {log && (
        <ul className={ui.items} aria-live="polite">
          {log.items.length === 0 && <li>{t("Nothing is recorded.", "कुछ दर्ज नहीं है।")}</li>}
          {log.items.map((item) => (
            <li key={item.id}>
              <strong>{names[item.kind] ?? item.kind}</strong>, {dayTime(item.recordedAt, lang)}
              <p className={ui.help}>
                {item.address}. {item.device}
              </p>
            </li>
          ))}
        </ul>
      )}
      {log?.next && (
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy}
          onClick={() => load(log.asked, log.items, log.next!)}
        >
          {t("Show older events", "पुरानी घटनाएँ दिखाएँ")}
        </button>
      )}
    </>
  );
}
