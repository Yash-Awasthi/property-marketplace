"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import { Nothing } from "@/components/nothing";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { When } from "@/components/when";
import { api } from "@/lib/api";
import { day, dayTime, priceRange, typedTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import styles from "../account.module.css";
import type { SectionProps } from "../section";
import { MoreButton } from "./more";

interface Lead {
  id: string;
  state: string;
  closedReason: string | null;
  byHand: boolean;
  waits: boolean;
  since: string;
  buyerName: string;
  sellerId: string;
  sellerName: string;
  typedAddress: string;
  type: string;
  intent: string;
  pricePaise: number | null;
  remindAt: string | null;
  notes: number;
}

interface LeadPage {
  items: Lead[];
  next: string | null;
  waiting: number;
  people: { id: string; name: string }[];
}

interface Note {
  id: string;
  body: string;
  remindAt: string | null;
  doneAt: string | null;
  createdAt: string;
  author: string;
}

const STATES: [string, string, string][] = [
  ["new", "New", "नई"],
  ["answered", "Answered", "जवाब दिया"],
  ["visit", "Visit", "विज़िट"],
  ["price", "Talking about price", "कीमत पर बात"],
  ["closed", "Closed", "बंद"],
];

const REASONS: [string, string, string][] = [
  ["sold", "Sold", "बिक गई"],
  ["let", "Let", "किराए पर गई"],
  ["not_interested", "Not interested", "रुचि नहीं"],
  ["no_answer", "No answer", "जवाब नहीं आया"],
  ["other", "Other", "अन्य"],
];

export function Leads({ lang }: SectionProps) {
  const t = pick(lang);
  const [waits, setWaits] = useState(false);
  const [state, setState] = useState("");
  const [responsible, setResponsible] = useState("");
  const [people, setPeople] = useState<LeadPage["people"]>([]);
  const [waiting, setWaiting] = useState<number>();
  const query = new URLSearchParams({
    ...(waits && { waits: "1" }),
    ...(state && { state }),
    ...(responsible && { responsible }),
  }).toString();
  const seen = useCallback((page: LeadPage) => {
    setPeople(page.people);
    setWaiting(page.waiting);
  }, []);
  return (
    <>
      <h1>{t("Enquiries", "पूछताछ")}</h1>
      <div className={ui.section}>
        <div className={styles.filters}>
          <button
            type="button"
            style={{ gridColumn: "auto" }}
            className={`${ui.button} ${ui.quiet}`}
            aria-pressed={waits}
            onClick={() => setWaits(!waits)}
          >
            {t("Waits for us", "हमारे जवाब का इंतज़ार")}
            {waiting !== undefined && ` (${waiting})`}
          </button>
          <select
            className={ui.input}
            aria-label={t("Which state", "कौन सी स्थिति")}
            value={state}
            onChange={(event) => setState(event.target.value)}
          >
            <option value="">{t("All states", "सभी स्थितियाँ")}</option>
            {STATES.map(([key, en, hi]) => (
              <option key={key} value={key}>
                {t(en, hi)}
              </option>
            ))}
          </select>
          {people.length > 1 && (
            <select
              className={ui.input}
              aria-label={t("Who is responsible", "ज़िम्मेदार कौन")}
              value={responsible}
              onChange={(event) => setResponsible(event.target.value)}
            >
              <option value="">{t("Everybody", "सभी लोग")}</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          )}
          <a className={`${ui.button} ${ui.quiet}`} href="/v1/leads/export" download>
            {t("Download as a file", "फ़ाइल के रूप में लें")}
          </a>
        </div>
        <LeadList key={query} lang={lang} query={query} filtered={Boolean(query)} seen={seen} />
      </div>
    </>
  );
}

interface ListProps {
  lang: Language;
  query: string;
  filtered: boolean;
  seen: (page: LeadPage) => void;
}

function LeadList({ lang, query, filtered, seen }: ListProps) {
  const t = pick(lang);
  const loaded = useLoad<LeadPage>(`/leads?${query}`);
  const [added, setAdded] = useState<Lead[]>([]);
  // Undefined until a further page was asked for.
  const [next, setNext] = useState<string | null>();
  const { busy, error, run } = useAction();
  const { data } = loaded;
  useEffect(() => {
    if (data) seen(data);
  }, [data, seen]);

  if (!loaded.data) return <Waiting error={loaded.error} lang={lang} retry={loaded.reload} />;
  const after = next === undefined ? loaded.data.next : next;
  const leads = [...loaded.data.items, ...added];
  const more = () =>
    run(async () => {
      const page = await api<LeadPage>(`/leads?${query}&after=${encodeURIComponent(after!)}`);
      setAdded((old) => [...old, ...page.items]);
      setNext(page.next);
    });

  return (
    <>
      {leads.length === 0 && (
        <Nothing>
          <p>
            {filtered
              ? t("No enquiry matches. Change the filter.", "कोई पूछताछ नहीं मिली। फ़िल्टर बदलें।")
              : t(
                  "No enquiries yet. They appear here when a buyer writes about your offer.",
                  "अभी कोई पूछताछ नहीं। खरीदार आपके प्रस्ताव के बारे में लिखेंगे तो यहाँ दिखेगी।",
                )}
          </p>
        </Nothing>
      )}
      <Problem error={error} lang={lang} />
      <ul className={`${ui.items} ${styles.rows}`}>
        {leads.map((lead) => (
          <Entry key={lead.id} lang={lang} lead={lead} />
        ))}
      </ul>
      {after && <MoreButton lang={lang} busy={busy} onClick={more} />}
    </>
  );
}

function Entry({ lang, lead }: { lang: Language; lead: Lead }) {
  const t = pick(lang);
  const [saved, setSaved] = useState({ state: lead.state, closedReason: lead.closedReason });
  const [byHand, setByHand] = useState(lead.byHand);
  const [state, setState] = useState(lead.state);
  const [reason, setReason] = useState(lead.closedReason ?? "");
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState({ count: lead.notes, remindAt: lead.remindAt });
  const { busy, error, run } = useAction();
  const changed = state !== saved.state || (state === "closed" && reason !== saved.closedReason);
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const body = { state, ...(state === "closed" && { closedReason: reason }) };
      setSaved(await api<typeof saved>(`/leads/${lead.id}/state`, { method: "PUT", body }));
      setByHand(true);
    });
  };
  return (
    <li>
      <span className={styles.sign} data-new={lead.waits || undefined} aria-hidden="true">
        {Array.from(lead.buyerName)[0]}
      </span>
      <div className={`${ui.row} ${ui.between}`}>
        <a href={`/${lang}/account/messages/${lead.id}`}>
          <strong>{lead.buyerName}</strong>
        </a>
        {lead.waits && saved.state !== "closed" && (
          <Badge tone="wait">{t(`Waits since ${day(lead.since, lang)}`, `${day(lead.since, lang)} से इंतज़ार`)}</Badge>
        )}
      </div>
      <p className={ui.help}>
        {typeName(lang, lead.type)}, {lead.typedAddress}
        {lead.pricePaise && `, ${priceRange(lead.pricePaise, lead.pricePaise, lang, lead.intent === "rent")}`}
        {`. ${lead.sellerName}`}
      </p>
      {notes.remindAt && (
        <p className={ui.help}>
          {t("Reminder:", "रिमाइंडर:")} {dayTime(notes.remindAt, lang)}
        </p>
      )}
      <form className={ui.row} onSubmit={save}>
        <select
          className={ui.input}
          aria-label={t(`State of ${lead.buyerName}`, `${lead.buyerName} की स्थिति`)}
          value={state}
          onChange={(event) => setState(event.target.value)}
        >
          {STATES.map(([key, en, hi]) => (
            <option key={key} value={key}>
              {t(en, hi)}
            </option>
          ))}
        </select>
        {state === "closed" && (
          <select
            className={ui.input}
            required
            aria-label={t("Why it is closed", "बंद करने का कारण")}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          >
            <option value="">{t("Choose the reason", "कारण चुनें")}</option>
            {REASONS.map(([key, en, hi]) => (
              <option key={key} value={key}>
                {t(en, hi)}
              </option>
            ))}
          </select>
        )}
        {changed && (
          <button type="submit" className={ui.button} disabled={busy}>
            {t("Save", "सहेजें")}
          </button>
        )}
      </form>
      {byHand && (
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api(`/leads/${lead.id}/state`, { method: "DELETE" });
              setByHand(false);
            })
          }
        >
          {t("Let the state follow the chat again", "स्थिति फिर बातचीत के हिसाब से बदलने दें")}
        </button>
      )}
      <Problem error={error} lang={lang} />
      <details onToggle={(event) => event.currentTarget.open && setOpen(true)}>
        <summary>
          {notes.count
            ? t(`Notes (${notes.count})`, `नोट (${notes.count})`)
            : t("Notes and reminder", "नोट और रिमाइंडर")}
          <span className={ui.hidden}> {lead.buyerName}</span>
        </summary>
        {open && <Notes lang={lang} id={lead.id} onLoaded={setNotes} />}
      </details>
    </li>
  );
}

interface NotesProps {
  lang: Language;
  id: string;
  onLoaded: (now: Pick<Lead, "remindAt"> & { count: number }) => void;
}

function Notes({ lang, id, onLoaded }: NotesProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Note[] }>(`/leads/${id}/notes`);
  const [body, setBody] = useState("");
  const [remind, setRemind] = useState("");
  const action = useAction();
  useEffect(() => {
    if (!data) return;
    const waiting = data.items.flatMap((note) => (note.remindAt && !note.doneAt ? [note.remindAt] : []));
    onLoaded({ count: data.items.length, remindAt: waiting.sort()[0] ?? null });
  }, [data, onLoaded]);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const change = (path: string, method: "POST" | "DELETE") =>
    action.run(async () => {
      await api(path, { method, ...(method === "POST" && { body: {} }) });
      reload();
    });
  const add = (event: FormEvent) => {
    event.preventDefault();
    void action.run(async () => {
      await api(`/leads/${id}/notes`, {
        method: "POST",
        body: { body, ...(remind && { remindAt: typedTime(remind) }) },
      });
      setBody("");
      setRemind("");
      reload();
    });
  };
  return (
    <div className={ui.stack}>
      <p className={ui.help}>{t("The buyer never sees these notes.", "खरीदार को ये नोट कभी नहीं दिखते।")}</p>
      <ul className={ui.items}>
        {data.items.map((note) => (
          <li key={note.id}>
            <p>{note.body}</p>
            <p className={ui.help}>
              {note.author}, {day(note.createdAt, lang)}
              {note.remindAt && `. ${t("Reminder:", "रिमाइंडर:")} ${dayTime(note.remindAt, lang)}`}
              {note.remindAt && note.doneAt && ` (${t("done", "हो गया")})`}
            </p>
            <div className={ui.row}>
              {note.remindAt && !note.doneAt && (
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  disabled={action.busy}
                  onClick={() => change(`/leads/notes/${note.id}/done`, "POST")}
                >
                  {t("Done", "हो गया")}
                </button>
              )}
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={action.busy}
                onClick={() => change(`/leads/notes/${note.id}`, "DELETE")}
              >
                {t("Delete note", "नोट हटाएँ")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <form className={ui.stack} onSubmit={add}>
        <Field label={t("New note", "नया नोट")} fault={action.error?.fields.body}>
          {(props) => (
            <textarea {...props} required maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          )}
        </Field>
        <Field
          label={t("Remind me on (optional)", "याद दिलाएँ (वैकल्पिक)")}
          help={t("In India time", "भारतीय समय में")}
          fault={action.error?.fields.remindAt}
        >
          {(props) => (
            <When
              lang={lang}
              {...props}
              className={ui.input}
              type="datetime-local"
              value={remind}
              onChange={(e) => setRemind(e.target.value)}
            />
          )}
        </Field>
        <Problem error={action.error} lang={lang} />
        <div className={ui.row}>
          <button type="submit" className={ui.button} disabled={action.busy}>
            {t("Add note", "नोट जोड़ें")}
          </button>
        </div>
      </form>
    </div>
  );
}
