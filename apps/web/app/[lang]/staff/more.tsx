"use client";

import { type FormEvent, type ReactNode, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, dayTime, money, parseMoney } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import { Decide } from "./decide";

interface Merge {
  id: string;
  createdAt: string;
  undoneAt: string | null;
  oldAddress: string;
  keptId: string;
  keptAddress: string;
}

export function Merges({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Merge[] }>("/staff/merges");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <>
      {data.items.length === 0 && <p>{t("No properties were joined yet.", "अभी कोई संपत्ति जोड़ी नहीं गई।")}</p>}
      <ul className={ui.items}>
        {data.items.map((merge) => (
          <li key={merge.id}>
            <p>
              {merge.oldAddress}
              <br />
              {t("is now part of", "अब इसका हिस्सा है:")}{" "}
              <a href={`/${lang}/property/${merge.keptId}`}>{merge.keptAddress}</a>
            </p>
            <p className={ui.help}>{dayTime(merge.createdAt, lang)}</p>
            {merge.undoneAt ? (
              <Badge>{t("Separated again", "फिर अलग किया गया")}</Badge>
            ) : (
              <Decide
                lang={lang}
                path={`/staff/merges/${merge.id}/undo`}
                done={reload}
                choices={[{ label: t("Ask to separate them", "अलग करने का अनुरोध करें"), body: {} }]}
              />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

interface Account {
  id: string;
  displayName: string;
  status: string;
  createdAt: string;
  roles: string[];
  checks: string[];
  liveOffers: number;
  upheldReports: number;
}

export function People({ lang, admin }: { lang: Language; admin: boolean }) {
  const t = pick(lang);
  const [form, setForm] = useState({ who: "", reason: "" });
  const [found, setFound] = useState<Account | null>(null);
  const [asked, setAsked] = useState(false);
  const { busy, error, run } = useAction();
  const find = () =>
    run(async () => {
      setFound(await api<Account>("/staff/accounts/find", { method: "POST", body: form }));
      setAsked(false);
    });
  return (
    <>
      <form
        className={ui.stack}
        onSubmit={(event) => {
          event.preventDefault();
          find();
        }}
      >
        <Field label={t("Mobile number, email or account id", "मोबाइल नंबर, ईमेल या खाते की आईडी")}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              required
              value={form.who}
              onChange={(event) => setForm({ ...form, who: event.target.value })}
            />
          )}
        </Field>
        <Field label={t("Why you are looking (recorded)", "क्यों देख रहे हैं (दर्ज होगा)")}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              required
              minLength={5}
              maxLength={1000}
              value={form.reason}
              onChange={(event) => setForm({ ...form, reason: event.target.value })}
            />
          )}
        </Field>
        <Problem error={error} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Find", "खोजें")}
        </button>
      </form>
      {found && (
        <section className={ui.section}>
          <h2>{found.displayName}</h2>
          <dl className={ui.facts}>
            <Fact name={t("Status", "स्थिति")}>{statusName(lang, found.status)}</Fact>
            <Fact name={t("Joined", "जुड़े")}>{day(found.createdAt, lang)}</Fact>
            <Fact name={t("Checks passed", "पूरी हुई जाँचें")}>
              {found.checks.map((kind) => checkName(lang, kind)).join(", ") || t("None", "कोई नहीं")}
            </Fact>
            <Fact name={t("Live offers", "चालू प्रस्ताव")}>{found.liveOffers}</Fact>
            <Fact name={t("Reports found right", "सही पाई गई शिकायतें")}>{found.upheldReports}</Fact>
            <Fact name={t("Roles", "भूमिकाएँ")}>{found.roles.join(", ")}</Fact>
          </dl>
          {asked && (
            <p role="status">
              {t(
                "Saved. A ban or a new role also needs a second person.",
                "सहेजा गया। रोक या नई भूमिका के लिए दूसरे व्यक्ति की मंज़ूरी चाहिए।",
              )}
            </p>
          )}
          <Decide
            lang={lang}
            path={`/staff/accounts/${found.id}/action`}
            done={() => {
              find();
              setAsked(true);
            }}
            choices={[
              { label: t("Restrict", "सीमित करें"), body: { action: "restrict" } },
              { label: t("Restore", "बहाल करें"), body: { action: "restore" } },
              { label: t("Ask for a ban", "रोक का अनुरोध करें"), body: { action: "suspend" }, danger: true },
            ]}
          />
          {admin && <Payments lang={lang} id={found.id} />}
          {admin && (
            <>
              <h3>{t("Give a staff role", "कर्मचारी की भूमिका दें")}</h3>
              <Decide
                lang={lang}
                path="/staff/roles"
                done={() => setAsked(true)}
                choices={(["support", "reviewer", "admin"] as const).map((role) => ({
                  label: {
                    support: t("Support", "सहायता"),
                    reviewer: t("Reviewer", "जाँचकर्ता"),
                    admin: t("Admin", "एडमिन"),
                  }[role],
                  body: { accountId: found.id, role },
                }))}
              />
            </>
          )}
        </section>
      )}
    </>
  );
}

interface Payment {
  id: string;
  amountPaise: number;
  refundedPaise: number;
  status: string;
  createdAt: string;
}

function Payments({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const { data, reload } = useLoad<{ items: Payment[] }>(`/staff/accounts/${id}/payments`);
  if (!data?.items.length) return null;
  return (
    <>
      <h3>{t("Payments", "भुगतान")}</h3>
      <ul className={ui.items}>
        {data.items.map((payment) => (
          <li key={payment.id}>
            {money(payment.amountPaise, lang, true)}, {day(payment.createdAt, lang)}, {statusName(lang, payment.status)}
            {payment.refundedPaise > 0 && `, ${t("returned", "वापस")} ${money(payment.refundedPaise, lang, true)}`}
            {payment.status === "paid" && payment.refundedPaise < payment.amountPaise && (
              <Decide
                lang={lang}
                path={`/staff/payments/${payment.id}/refund`}
                done={reload}
                choices={[
                  {
                    label: t("Return all that is left", "बची पूरी रकम लौटाएँ"),
                    body: { amountPaise: payment.amountPaise - payment.refundedPaise },
                    danger: true,
                  },
                ]}
              />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Typed in from the state's site by a reviewer, because no free lookup may be used by a program. */
export function LandRecordForm({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [form, setForm] = useState({ property: "", source: "", facts: "" });
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const id = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/.exec(form.property)?.[0];
  const record = Object.fromEntries(
    form.facts
      .split("\n")
      .map((line) => line.split(/:(.*)/s).map((part) => part.trim()))
      .filter(([name, value]) => name && value),
  );
  return (
    <form
      className={ui.stack}
      onSubmit={async (event) => {
        event.preventDefault();
        setSaved(false);
        if (
          await run(() =>
            api(`/staff/properties/${id}/land-record`, { method: "POST", body: { source: form.source, record } }),
          )
        ) {
          setSaved(true);
          setForm({ property: "", source: "", facts: "" });
        }
      }}
    >
      <Field label={t("Address of the property page", "संपत्ति पेज का पता")}>
        {(field) => (
          <input
            {...field}
            className={ui.input}
            required
            value={form.property}
            onChange={(event) => setForm({ ...form, property: event.target.value })}
          />
        )}
      </Field>
      <Field label={t("Source", "स्रोत")} help={t("For example Bhuiyan, B-1", "जैसे भुइयाँ, बी-1")}>
        {(field) => (
          <input
            {...field}
            className={ui.input}
            required
            minLength={3}
            maxLength={200}
            value={form.source}
            onChange={(event) => setForm({ ...form, source: event.target.value })}
          />
        )}
      </Field>
      <Field
        label={t("Facts, one on each line", "जानकारी, हर पंक्ति में एक")}
        help={t("For example Khasra: 48/1. Leave out owners’ names.", "जैसे खसरा: 48/1। मालिकों के नाम न लिखें।")}
      >
        {(field) => (
          <textarea
            {...field}
            required
            value={form.facts}
            onChange={(event) => setForm({ ...form, facts: event.target.value })}
          />
        )}
      </Field>
      <Problem error={error} lang={lang} />
      <button type="submit" className={ui.button} disabled={busy || !id || !Object.keys(record).length}>
        {t("Save the record", "रिकॉर्ड सहेजें")}
      </button>
      <p role="status">{saved && t("Saved.", "सहेजा गया।")}</p>
    </form>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

export function Professionals({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{
    items: { id: string; kind: string; name: string; licence: string; paysUs: boolean }[];
  }>("/professionals");
  const empty = { kind: "lawyer", name: "", licence: "", stateCode: "CG", reason: "" };
  const [form, setForm] = useState(empty);
  const [paysUs, setPaysUs] = useState(false);
  const { busy, error: fault, run } = useAction();
  const kinds: Record<string, string> = { lawyer: t("Lawyer", "वकील"), surveyor: t("Surveyor", "सर्वेयर") };
  const field = (key: keyof typeof form, label: string) => (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          required
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (await run(() => api("/staff/professionals", { method: "POST", body: { ...form, paysUs } }))) {
      setForm(empty);
      reload();
    }
  };
  return (
    <>
      {data ? (
        <ul className={ui.items}>
          {data.items.map((item) => (
            <li key={item.id}>
              <strong>{item.name}</strong>, {kinds[item.kind]}, {item.licence}
              {item.paysUs && t(". Pays us.", "। हमें भुगतान करते हैं।")}
            </li>
          ))}
        </ul>
      ) : (
        <Waiting error={error} lang={lang} retry={reload} />
      )}
      <h2>{t("Add one after checking the licence", "लाइसेंस जाँचकर जोड़ें")}</h2>
      <form className={ui.stack} onSubmit={save}>
        <div className={ui.two}>
          <Field label={t("Work", "काम")}>
            {(props) => (
              <select {...props} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
                {Object.entries(kinds).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {field("name", t("Name", "नाम"))}
          {field("licence", t("Licence number", "लाइसेंस नंबर"))}
          {field("stateCode", t("State code", "राज्य कोड"))}
          {field("reason", t("How you checked", "कैसे जाँचा"))}
        </div>
        <label className={ui.tick}>
          <input type="checkbox" checked={paysUs} onChange={(event) => setPaysUs(event.target.checked)} />
          <span>{t("Pays us for introductions (shown to people)", "परिचय के लिए हमें भुगतान करते हैं (लोगों को दिखेगा)")}</span>
        </label>
        <Problem error={fault} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Add", "जोड़ें")}
        </button>
      </form>
    </>
  );
}

export function Plans({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{
    free: boolean;
    items: { id: string; name: string; days: number; totalPaise: number }[];
  }>("/plans");
  const empty = { name: "", price: "", taxPercent: "18", days: "30", checkHours: "", refundTerms: "" };
  const [form, setForm] = useState(empty);
  const { busy, error: fault, run } = useAction();
  const field = (key: keyof typeof form, label: string, type = "text", required = true) => (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          type={type}
          required={required}
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const body = {
      name: form.name,
      pricePaise: parseMoney(form.price) ?? 0,
      taxPercent: Number(form.taxPercent),
      days: Number(form.days),
      promises: form.checkHours ? { checkHours: Number(form.checkHours) } : {},
      refundTerms: form.refundTerms,
    };
    if (await run(() => api("/staff/plans", { method: "POST", body }))) {
      setForm(empty);
      reload();
    }
  };
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <>
      {data.free && (
        <p className={ui.note}>
          {t(
            "The site is free. Plans saved here stay hidden until the platform fee is switched on.",
            "साइट अभी मुफ़्त है। यहाँ सहेजे प्लान फ़ीस चालू होने तक छिपे रहेंगे।",
          )}
        </p>
      )}
      <ul className={ui.items}>
        {data.items.map((plan) => (
          <li key={plan.id}>
            <strong>{plan.name}</strong>: {money(plan.totalPaise, lang)}, {plan.days} {t("days", "दिन")}
          </li>
        ))}
      </ul>
      <h2>{t("New plan", "नया प्लान")}</h2>
      <form className={ui.stack} onSubmit={save}>
        <div className={ui.two}>
          {field("name", t("Name", "नाम"))}
          {field("price", t("Price before tax (₹)", "टैक्स से पहले कीमत (₹)"))}
          {field("taxPercent", t("Tax percent", "टैक्स प्रतिशत"), "number")}
          {field("days", t("Days", "दिन"), "number")}
          {field("checkHours", t("Checks finished within hours (optional)", "जाँच कितने घंटे में (वैकल्पिक)"), "number", false)}
          {field("refundTerms", t("Refund terms", "रिफ़ंड की शर्तें"))}
        </div>
        <Problem error={fault} lang={lang} />
        <button type="submit" className={ui.button} disabled={busy}>
          {t("Save the plan", "प्लान सहेजें")}
        </button>
      </form>
    </>
  );
}
