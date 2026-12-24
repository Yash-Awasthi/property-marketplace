"use client";

import { type FormEvent, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { ApiError, api } from "@/lib/api";
import { day, dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { Decide } from "./decide";

interface RuleSet {
  id: string;
  stateCode: string;
  version: number;
  openToPublic: boolean;
  rules: object;
  sources: { title: string; url?: string }[];
  reviewedBy: string | null;
  effectiveFrom: string;
}

export function StateRules({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: RuleSet[] }>("/staff/state-rules");
  const [form, setForm] = useState({
    stateCode: "",
    rules: "",
    sourceTitle: "",
    sourceUrl: "",
    reviewedBy: "",
    effectiveFrom: "",
    reason: "",
  });
  const [openState, setOpenState] = useState(false);
  const { busy, error: fault, run } = useAction();
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const field = (key: keyof typeof form, label: string, type = "text") => (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          type={type}
          required
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const save = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      let rules: unknown;
      try {
        rules = JSON.parse(form.rules);
      } catch {
        throw new ApiError(400, {
          code: "BAD_REQUEST",
          message: t("The rules are not valid JSON.", "नियम सही JSON नहीं हैं।"),
        });
      }
      const today = new Date().toISOString().slice(0, 10);
      await api("/staff/state-rules", {
        method: "POST",
        body: {
          stateCode: form.stateCode.toUpperCase(),
          openToPublic: openState,
          rules,
          sources: [{ title: form.sourceTitle, url: form.sourceUrl, checkedOn: today }],
          reviewedBy: form.reviewedBy,
          effectiveFrom: form.effectiveFrom,
          reason: form.reason,
        },
      });
      reload();
    });
  };
  return (
    <>
      <ul className={ui.items}>
        {data.items.map((set) => (
          <li key={set.id}>
            <div className={`${ui.row} ${ui.between}`}>
              <strong>
                {set.stateCode}, {t("version", "रूप")} {set.version}
              </strong>
              <Badge tone={set.openToPublic ? "good" : "wait"}>
                {set.openToPublic ? t("Open", "खुला") : t("Closed", "बंद")}
              </Badge>
            </div>
            <p>
              {t("From", "से")} {day(set.effectiveFrom, lang)}. {t("Reviewed by", "जाँचा")}:{" "}
              {set.reviewedBy ?? t("nobody yet", "अभी किसी ने नहीं")}
            </p>
            <details>
              <summary>{t("Rules and sources", "नियम और स्रोत")}</summary>
              <Scroll label={t("Rules", "नियम")}>
                <pre>{JSON.stringify(set.rules, null, 2)}</pre>
              </Scroll>
              <ul>
                {set.sources.map((source) => (
                  <li key={source.title}>{source.url ? <a href={source.url}>{source.title}</a> : source.title}</li>
                ))}
              </ul>
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                onClick={() =>
                  setForm({ ...form, stateCode: set.stateCode, rules: JSON.stringify(set.rules, null, 2) })
                }
              >
                {t("Start a new version from this", "इससे नया रूप बनाएँ")}
              </button>
            </details>
          </li>
        ))}
      </ul>
      <h2>{t("New version", "नया रूप")}</h2>
      <form className={ui.stack} onSubmit={save}>
        <div className={ui.two}>
          {field("stateCode", t("State code", "राज्य कोड"))}
          {field("effectiveFrom", t("Starts on", "शुरू होने की तारीख"), "date")}
          {field("reviewedBy", t("Lawyer who reviewed it", "जाँचने वाले वकील"))}
          {field("sourceTitle", t("Source", "स्रोत"))}
          {field("sourceUrl", t("Source address", "स्रोत का पता"), "url")}
          {field("reason", t("Reason", "कारण"))}
        </div>
        <Field label={t("Rules (JSON)", "नियम (JSON)")}>
          {(props) => (
            <textarea
              {...props}
              required
              style={{ minHeight: 260 }}
              value={form.rules}
              onChange={(event) => setForm({ ...form, rules: event.target.value })}
            />
          )}
        </Field>
        <label className={ui.tick}>
          <input type="checkbox" checked={openState} onChange={(event) => setOpenState(event.target.checked)} />
          <span>{t("Open this state to the public", "यह राज्य सबके लिए खोलें")}</span>
        </label>
        <Problem error={fault} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Save the new version", "नया रूप सहेजें")}
        </button>
      </form>
    </>
  );
}

interface Entry {
  id: number;
  action: string;
  subjectType: string;
  subjectId: string | null;
  reason: string | null;
  recordedAt: string;
  actor: string | null;
}

export function Audit({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [form, setForm] = useState({ action: "", subject: "", from: "", to: "" });
  const [query, setQuery] = useState("");
  const { data, error, reload } = useLoad<{ items: Entry[] }>(`/staff/audit?${query}`);
  const field = (key: keyof typeof form, label: string, type = "text") => (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          type={type}
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  return (
    <>
      <form
        className={ui.stack}
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(new URLSearchParams(Object.entries(form).filter(([, value]) => value.trim())).toString());
        }}
      >
        <div className={ui.two}>
          {field("action", t("Action starts with", "काम का नाम"))}
          {field("subject", t("Item id", "वस्तु की आईडी"))}
          {field("from", t("From", "से"), "date")}
          {field("to", t("To", "तक"), "date")}
        </div>
        <button type="submit" className={`${ui.button} ${ui.quiet}`}>
          {t("Search", "खोजें")}
        </button>
      </form>
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <Scroll label={t("Audit", "लेखा")}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th scope="col">{t("Time", "समय")}</th>
                <th scope="col">{t("Person", "व्यक्ति")}</th>
                <th scope="col">{t("Action", "काम")}</th>
                <th scope="col">{t("Reason", "कारण")}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((entry) => (
                <tr key={entry.id}>
                  <td>{dayTime(entry.recordedAt, lang)}</td>
                  <td>{entry.actor ?? t("Program", "प्रोग्राम")}</td>
                  <td>
                    {entry.action}
                    <br />
                    <small>
                      {entry.subjectType} {entry.subjectId}
                    </small>
                  </td>
                  <td>{entry.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
      {data && data.items.length === 50 && (
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          onClick={() => {
            const next = new URLSearchParams(query);
            next.set("before", String(data.items.at(-1)!.id));
            setQuery(next.toString());
          }}
        >
          {t("Older", "पुराने")}
        </button>
      )}
    </>
  );
}

export function Switches({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ platformFee: boolean; advertising: boolean }>("/features");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const rows = [
    ["platform_fee", t("Platform fee", "प्लेटफ़ॉर्म फ़ीस"), data.platformFee],
    ["advertising", t("Advertising", "विज्ञापन"), data.advertising],
  ] as const;
  return (
    <ul className={ui.items}>
      {rows.map(([name, label, on]) => (
        <li key={name}>
          <div className={ui.row}>
            <strong>{label}</strong>{" "}
            <Badge tone={on ? "good" : undefined}>{on ? t("On", "चालू") : t("Off", "बंद")}</Badge>
          </div>
          <Decide
            lang={lang}
            path={`/staff/features/${name}`}
            method="PUT"
            done={reload}
            choices={[
              { label: on ? t("Switch off", "बंद करें") : t("Switch on", "चालू करें"), body: { enabled: !on }, danger: !on },
            ]}
          />
        </li>
      ))}
    </ul>
  );
}
