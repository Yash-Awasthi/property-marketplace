"use client";

import { type FormEvent, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { SectionProps } from "../section";

const RIGHTS = ["listings.write", "listings.read", "leads.read"] as const;
const EVENTS = ["lead.created", "listing.changed"] as const;

interface Key {
  id: string;
  name: string;
  shown: string;
  rights: string[];
  endsAt: string;
  endedAt: string | null;
  lastUsedAt: string | null;
  madeBy: string;
}
interface Address {
  id: string;
  url: string;
  events: string[];
}
interface Addresses {
  items: Address[];
  failed: { id: string; addressId: string; kind: string; createdAt: string; lastAnswer: string | null }[];
}
interface SignIn {
  redirectUrl: string;
  signIn: {
    issuer: string;
    clientId: string;
    domain: string;
    provedAt: string | null;
    record: { name: string; value: string };
    startUrl: string;
  } | null;
}

const label = (lang: Language, value: string) => {
  const t = pick(lang);
  const names: Record<string, string> = {
    "listings.write": t("Add listings", "प्रस्ताव जोड़ना"),
    "listings.read": t("Read listings", "प्रस्ताव पढ़ना"),
    "leads.read": t("Read enquiries", "पूछताछ पढ़ना"),
    "lead.created": t("A new enquiry", "नई पूछताछ"),
    "listing.changed": t("A listing changed", "प्रस्ताव बदला"),
  };
  return names[value] ?? value;
};

/** A secret that the server tells only now. */
function Once({ lang, value }: { lang: Language; value: string }) {
  const t = pick(lang);
  return (
    <div className={ui.note} role="status">
      <p>{t("Copy it now. It is not shown again.", "इसे अभी कॉपी करें। यह दोबारा नहीं दिखेगा।")}</p>
      <p style={{ overflowWrap: "anywhere" }}>
        <code>{value}</code>
      </p>
    </div>
  );
}

function Ticks({
  lang,
  legend,
  all,
  chosen,
  set,
}: {
  lang: Language;
  legend: string;
  all: readonly string[];
  chosen: string[];
  set: (next: string[]) => void;
}) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      {all.map((value) => (
        <label key={value} className={ui.row}>
          <input
            type="checkbox"
            checked={chosen.includes(value)}
            onChange={(event) =>
              set(event.target.checked ? [...chosen, value] : chosen.filter((other) => other !== value))
            }
          />
          {label(lang, value)}
        </label>
      ))}
    </fieldset>
  );
}

function Keys({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Key[] }>("/office/keys");
  const action = useAction();
  const [name, setName] = useState("");
  const [days, setDays] = useState(90);
  const [rights, setRights] = useState<string[]>([]);
  const [made, setMade] = useState("");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run(async () => {
      const saved = await api<{ key: string }>("/office/keys", {
        method: "POST",
        body: { name: name.trim(), rights, days },
      });
      setMade(saved.key);
      setName("");
      reload();
    });
  };
  const end = (id: string) =>
    action.run(async () => {
      await api(`/office/keys/${id}`, { method: "DELETE" });
      reload();
    });
  return (
    <section className={ui.section}>
      <h2>{t("Keys", "कुंजियाँ")}</h2>
      <Problem error={action.error} lang={lang} />
      <ul className={ui.items}>
        {data.items.map((key) => {
          const over = key.endedAt !== null || new Date(key.endsAt) <= new Date();
          return (
            <li key={key.id}>
              <strong>{key.name}</strong> <code>{key.shown}…</code>{" "}
              {over && <Badge tone="bad">{t("Ended", "समाप्त")}</Badge>}
              <p className={ui.help}>
                {key.rights.map((right) => label(lang, right)).join(", ")}.{" "}
                {t(`Made by ${key.madeBy}. `, `${key.madeBy} ने बनाई। `)}
                {!over && t(`Ends ${day(key.endsAt, lang)}. `, `${day(key.endsAt, lang)} को खत्म होगी। `)}
                {key.lastUsedAt &&
                  t(`Last used ${day(key.lastUsedAt, lang)}.`, `आखिरी उपयोग ${day(key.lastUsedAt, lang)}।`)}
              </p>
              {!over && (
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  disabled={action.busy}
                  onClick={() => end(key.id)}
                >
                  {t("End this key", "यह कुंजी खत्म करें")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {made && <Once lang={lang} value={made} />}
      <form className={ui.stack} onSubmit={submit}>
        <Field label={t("Name of the key", "कुंजी का नाम")} fault={action.error?.fields?.name}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              required
              maxLength={60}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Field label={t("Days until it ends", "कितने दिन चलेगी")} fault={action.error?.fields?.days}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              type="number"
              required
              min={1}
              max={365}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            />
          )}
        </Field>
        <Ticks
          lang={lang}
          legend={t("What the key may do", "कुंजी क्या कर सकती है")}
          all={RIGHTS}
          chosen={rights}
          set={setRights}
        />
        <div>
          <button type="submit" className={ui.button} disabled={action.busy || !rights.length}>
            {t("Make a key", "कुंजी बनाएँ")}
          </button>
        </div>
      </form>
    </section>
  );
}

function Events({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Addresses>("/office/addresses");
  const action = useAction();
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [secret, setSecret] = useState("");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run(async () => {
      const saved = await api<{ secret: string }>("/office/addresses", {
        method: "POST",
        body: { url: url.trim(), events },
      });
      setSecret(saved.secret);
      setUrl("");
      reload();
    });
  };
  const remove = (id: string) =>
    action.run(async () => {
      await api(`/office/addresses/${id}`, { method: "DELETE" });
      reload();
    });
  return (
    <section className={ui.section}>
      <h2>{t("Messages to your program", "आपके प्रोग्राम को संदेश")}</h2>
      <Problem error={action.error} lang={lang} />
      <ul className={ui.items}>
        {data.items.map((address) => (
          <li key={address.id}>
            <p style={{ overflowWrap: "anywhere" }}>{address.url}</p>
            <p className={ui.help}>{address.events.map((kind) => label(lang, kind)).join(", ")}</p>
            {data.failed
              .filter((event) => event.addressId === address.id)
              .map((event) => (
                <p key={event.id}>
                  <Badge tone="bad">{t("Not delivered", "नहीं पहुँचा")}</Badge> {label(lang, event.kind)},{" "}
                  {day(event.createdAt, lang)}
                </p>
              ))}
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={action.busy}
              onClick={() => remove(address.id)}
            >
              {t("Remove", "हटाएँ")}
            </button>
          </li>
        ))}
      </ul>
      {secret && <Once lang={lang} value={secret} />}
      <form className={ui.stack} onSubmit={submit}>
        <Field
          label={t("Address (https)", "पता (https)")}
          help={t("It has to answer our test message.", "इसे हमारे जाँच संदेश का जवाब देना होगा।")}
          fault={action.error?.fields?.url}
        >
          {(field) => (
            <input
              {...field}
              className={ui.input}
              type="url"
              required
              maxLength={500}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          )}
        </Field>
        <Ticks lang={lang} legend={t("Tell it about", "किस बारे में बताएँ")} all={EVENTS} chosen={events} set={setEvents} />
        <div>
          <button type="submit" className={ui.button} disabled={action.busy || !events.length}>
            {t("Add the address", "पता जोड़ें")}
          </button>
        </div>
      </form>
    </section>
  );
}

const EMPTY = { issuer: "", clientId: "", clientSecret: "", domain: "" };

function TeamSignIn({ lang, owner }: { lang: Language; owner: boolean }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<SignIn>("/office/sign-in");
  const action = useAction();
  const [form, setForm] = useState(EMPTY);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const change = (method: "POST" | "PUT" | "DELETE", path: string, body?: object) =>
    action.run(async () => {
      await api(path, { method, body });
      if (method === "PUT") setForm(EMPTY);
      reload();
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void change("PUT", "/office/sign-in", form);
  };
  const field = (name: keyof typeof EMPTY, text: string, type = "text") => (
    <Field label={text} fault={action.error?.fields?.[name]}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          type={type}
          autoComplete="off"
          required
          value={form[name]}
          onChange={(event) => setForm({ ...form, [name]: event.target.value })}
        />
      )}
    </Field>
  );
  const set = data.signIn;
  return (
    <section className={ui.section}>
      <h2>{t("Sign-in through your own system", "अपने सिस्टम से साइन इन")}</h2>
      <p className={ui.help}>
        {t(
          "For OpenID Connect. It lets in only members and invited people whose email is of your domain.",
          "OpenID Connect के लिए। इससे वही सदस्य और बुलाए गए लोग आ सकते हैं जिनका ईमेल आपके डोमेन का है।",
        )}
      </p>
      <p className={ui.help} style={{ overflowWrap: "anywhere" }}>
        {t("Return address to register there: ", "वहाँ दर्ज करने का वापसी पता: ")}
        <code>{data.redirectUrl}</code>
      </p>
      <Problem error={action.error} lang={lang} />
      {set && (
        <div style={{ overflowWrap: "anywhere" }}>
          <p>
            <strong>{set.domain}</strong>{" "}
            <Badge tone={set.provedAt ? "good" : "wait"}>
              {set.provedAt ? t("Proved", "साबित") : t("Not proved yet", "अभी साबित नहीं")}
            </Badge>
          </p>
          {set.provedAt ? (
            <p>
              {t("Your team signs in at: ", "आपकी टीम यहाँ से साइन इन करे: ")}
              <a href={set.startUrl}>{set.startUrl}</a>
            </p>
          ) : (
            <>
              <p>{t("Add this TXT record to your domain:", "अपने डोमेन में यह TXT रिकॉर्ड जोड़ें:")}</p>
              <p>
                <code>{set.record.name}</code>
              </p>
              <p>
                <code>{set.record.value}</code>
              </p>
              <button
                type="button"
                className={ui.button}
                disabled={action.busy}
                onClick={() => change("POST", "/office/sign-in/proof")}
              >
                {t("Check the record", "रिकॉर्ड जाँचें")}
              </button>
            </>
          )}
          <button
            type="button"
            className={`${ui.button} ${ui.quiet}`}
            disabled={action.busy}
            onClick={() => change("DELETE", "/office/sign-in")}
          >
            {t("Remove", "हटाएँ")}
          </button>
        </div>
      )}
      {owner ? (
        <form className={ui.stack} onSubmit={submit}>
          {field("issuer", t("Issuer address", "जारीकर्ता का पता"), "url")}
          {field("clientId", t("Client id", "क्लाइंट आईडी"))}
          {field("clientSecret", t("Client secret", "क्लाइंट सीक्रेट"), "password")}
          {field("domain", t("Email domain", "ईमेल डोमेन"))}
          <div>
            <button type="submit" className={ui.button} disabled={action.busy}>
              {t("Save", "सहेजें")}
            </button>
          </div>
        </form>
      ) : (
        <p>
          {t("Only the owner of the office can set this up or change it.", "इसे केवल दफ़्तर के मालिक लगा या बदल सकते हैं।")}
        </p>
      )}
    </section>
  );
}

export function Partners({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ partners: boolean }>("/features");
  const office = useLoad<{ office: object | null; me?: { role: string } }>(data?.partners ? "/office" : null);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const open = data.partners;
  if (open && !office.data) return <Waiting error={office.error} lang={lang} retry={office.reload} />;
  const role = office.data?.me?.role;
  return (
    <>
      <h1>{t("Own programs", "अपने प्रोग्राम")}</h1>
      {!open ? (
        <p>{t("This is not open yet.", "यह अभी शुरू नहीं हुआ है।")}</p>
      ) : role === "owner" || role === "manager" ? (
        <>
          <p className={ui.lead}>
            {t(
              "Connect the software of your office: listings in, enquiries out.",
              "अपने दफ़्तर का सॉफ़्टवेयर जोड़ें: प्रस्ताव अंदर, पूछताछ बाहर।",
            )}
          </p>
          <Keys lang={lang} />
          <Events lang={lang} />
          <TeamSignIn lang={lang} owner={role === "owner"} />
        </>
      ) : (
        <p>{t("Only the owner or a manager of an office sets this up.", "इसे केवल दफ़्तर के मालिक या प्रबंधक लगाते हैं।")}</p>
      )}
    </>
  );
}
