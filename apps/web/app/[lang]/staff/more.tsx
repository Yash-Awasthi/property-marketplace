"use client";

import { type FormEvent, type ReactNode, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, dayTime, money, parseMoney } from "@/lib/format";
import { landFact, recordDates } from "@/lib/land-text";
import type { Language } from "@/lib/site";
import { checkName, type Pick, pick, statusName } from "@/lib/text";
import { Decide } from "./decide";
import type { Row } from "./queues/complaints";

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
  restrictedReason: string | null;
  restrictedUntil: string | null;
}

const staffRoles = (t: Pick) =>
  ({
    support: t("Support", "सहायता"),
    reviewer: t("Reviewer", "जाँचकर्ता"),
    admin: t("Admin", "एडमिन"),
  }) as const;
type StaffRole = keyof ReturnType<typeof staffRoles>;

const approvalNews = (t: Pick) =>
  t(
    "Sent. An administrator who did not ask must approve it under Second approval.",
    "भेज दिया। “दूसरी मंज़ूरी” में कोई ऐसा प्रशासक मंज़ूरी देगा जिसने यह नहीं माँगा।",
  );

export function People(props: { lang: Language; admin: boolean; reviewer: boolean; myId: string }) {
  const { lang, admin, reviewer, myId } = props;
  const t = pick(lang);
  const [form, setForm] = useState({ who: "", reason: "" });
  /** `askedFor`: the reason of the search, whatever is typed in the form since. */
  const [found, setFound] = useState<(Account & { askedFor: string }) | null>(null);
  const [news, setNews] = useState("");
  const { busy, error, run } = useAction();
  const find = (who: string, reason: string) =>
    run(async () => {
      const account = await api<Account>("/staff/accounts/find", { method: "POST", body: { who, reason } });
      setFound({ ...account, askedFor: reason });
    });
  return (
    <>
      {reviewer && <Restrictions lang={lang} />}
      <h2>{t("Find a person", "व्यक्ति खोजें")}</h2>
      <form
        className={ui.stack}
        onSubmit={(event) => {
          event.preventDefault();
          setNews("");
          // Whoever was found before must not stand under a search that fails.
          setFound(null);
          void find(form.who, form.reason);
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
        <section key={found.id} className={ui.section}>
          <h2>{found.displayName}</h2>
          <dl className={ui.facts}>
            <Fact name={t("Status", "स्थिति")}>{statusName(lang, found.status)}</Fact>
            {found.restrictedReason && <Fact name={t("Why", "क्यों")}>{found.restrictedReason}</Fact>}
            {found.restrictedUntil && (
              <Fact name={t("A second person looks by", "दूसरा व्यक्ति इस समय तक देखे")}>
                {dayTime(found.restrictedUntil, lang)}
              </Fact>
            )}
            <Fact name={t("Joined", "जुड़े")}>{day(found.createdAt, lang)}</Fact>
            <Fact name={t("Checks passed", "पूरी हुई जाँचें")}>
              {found.checks.map((kind) => checkName(lang, kind)).join(", ") || t("None", "कोई नहीं")}
            </Fact>
            <Fact name={t("Live offers", "चालू प्रस्ताव")}>{found.liveOffers}</Fact>
            <Fact name={t("Reports found right", "सही पाई गई शिकायतें")}>{found.upheldReports}</Fact>
            <Fact name={t("Roles", "भूमिकाएँ")}>
              {found.roles
                .map((role) => staffRoles(t)[role as StaffRole])
                .filter(Boolean)
                .join(", ") || t("No staff role", "कोई कर्मचारी भूमिका नहीं")}
            </Fact>
          </dl>
          <p role="status">{news}</p>
          {reviewer ? (
            <Standing
              lang={lang}
              account={found}
              done={(text) => {
                setNews(text);
                void find(found.id, found.askedFor);
              }}
            />
          ) : (
            <p>{t("A reviewer decides about restrictions and bans.", "सीमा और रोक का फ़ैसला जाँचकर्ता करते हैं।")}</p>
          )}
          {admin && <Payments lang={lang} id={found.id} />}
          {admin && found.id !== myId && <Access lang={lang} account={found} done={setNews} />}
        </section>
      )}
    </>
  );
}

/** A restriction or ban, with what may be done about it in each state. */
function Standing({ lang, account, done }: { lang: Language; account: Account; done: (news: string) => void }) {
  const t = pick(lang);
  const banned = account.status === "suspended";
  const restricted = account.status === "restricted";
  const choice = (label: string, action: string, danger = false) => ({ label, body: { action }, danger });
  return (
    <>
      <h3>{t("Restriction and ban", "सीमा और रोक")}</h3>
      <Decide
        lang={lang}
        path={`/staff/accounts/${account.id}/action`}
        reasonLabel={t("Reason for this decision", "इस फ़ैसले का कारण")}
        done={(answer) => done(answer?.action ? approvalNews(t) : t("Saved.", "सहेजा गया।"))}
        choices={
          banned
            ? [
                choice(t("Ask to lift the ban", "रोक हटाने का अनुरोध करें"), "restore"),
                choice(t("Ask to make it a restriction", "इसे सीमा में बदलने का अनुरोध करें"), "restrict"),
              ]
            : [
                ...(!restricted ? [choice(t("Restrict", "सीमित करें"), "restrict")] : []),
                ...(restricted && account.restrictedUntil
                  ? [choice(t("Keep the restriction", "सीमा बनाए रखें"), "restrict")]
                  : []),
                ...(restricted ? [choice(t("Lift the restriction", "सीमा हटाएँ"), "restore")] : []),
                choice(t("Ask for a ban", "रोक का अनुरोध करें"), "suspend", true),
              ]
        }
      />
    </>
  );
}

/** Staff roles and passkeys. Each change waits for a second administrator. */
function Access({ lang, account, done }: { lang: Language; account: Account; done: (news: string) => void }) {
  const t = pick(lang);
  const names = staffRoles(t);
  const all = Object.keys(names) as StaffRole[];
  const held = all.filter((role) => account.roles.includes(role));
  const other = all.filter((role) => !account.roles.includes(role));
  const sent = () => done(approvalNews(t));
  return (
    <>
      {other.length > 0 && (
        <>
          <h3>{t("Give a staff role", "कर्मचारी की भूमिका दें")}</h3>
          <Decide
            lang={lang}
            path="/staff/roles"
            reasonLabel={t("Reason for giving the role", "भूमिका देने का कारण")}
            done={sent}
            choices={other.map((role) => ({
              label: t(`Give ${names[role]}`, `${names[role]} बनाएँ`),
              body: { accountId: account.id, role },
            }))}
          />
        </>
      )}
      {held.length > 0 && (
        <>
          <h3>{t("Take a staff role away", "कर्मचारी की भूमिका हटाएँ")}</h3>
          <Decide
            lang={lang}
            path="/staff/roles/remove"
            reasonLabel={t("Reason for taking it away", "भूमिका हटाने का कारण")}
            done={sent}
            choices={held.map((role) => ({
              label: t(`Take away ${names[role]}`, `${names[role]} हटाएँ`),
              body: { accountId: account.id, role },
              danger: true,
            }))}
          />
          <h3>{t("Lost passkey", "खोई हुई पासकी")}</h3>
          <Decide
            lang={lang}
            path="/staff/passkey-resets"
            reasonLabel={t("Reason for the reset", "पासकी हटाने का कारण")}
            done={sent}
            choices={[
              {
                label: t("Ask to reset the passkeys", "पासकी हटाने का अनुरोध करें"),
                body: { accountId: account.id },
                danger: true,
              },
            ]}
          />
        </>
      )}
    </>
  );
}

interface Restriction {
  id: string;
  displayName: string;
  reason: string | null;
  /** When a second reviewer should have looked. */
  until: string;
}

function Restrictions({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Restriction[] }>("/staff/restrictions");
  const [news, setNews] = useState("");
  return (
    <>
      <h2>{t("Restrictions to look at", "जाँचने के लिए सीमाएँ")}</h2>
      <p role="status">{news}</p>
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <ul className={ui.items}>
          {data.items.length === 0 && <li>{t("Nothing is waiting here.", "यहाँ कुछ बाकी नहीं है।")}</li>}
          {data.items.map((item) => (
            <li key={item.id}>
              <h3>{item.displayName}</h3>
              <p>{item.reason}</p>
              <Badge tone={new Date(item.until).getTime() < Date.now() ? "bad" : "wait"}>
                {t("Look by", "इस समय तक देखें")} {dayTime(item.until, lang)}
              </Badge>
              <Decide
                lang={lang}
                path={`/staff/accounts/${item.id}/action`}
                reasonLabel={t("What you found", "आपने क्या पाया")}
                done={(answer) => {
                  setNews(answer?.action ? approvalNews(t) : t("Saved.", "सहेजा गया।"));
                  reload();
                }}
                choices={[
                  { label: t("Keep the restriction", "सीमा बनाए रखें"), body: { action: "restrict" } },
                  { label: t("Lift the restriction", "सीमा हटाएँ"), body: { action: "restore" } },
                ]}
              />
            </li>
          ))}
        </ul>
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
  const features = useLoad<{ landRecords?: boolean }>("/features");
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
      {features.data?.landRecords && id && <AskRecord key={id} lang={lang} id={id} />}
    </form>
  );
}

function AskRecord({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [said, setSaid] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const ask = async (by: "khasra" | "ulpin") => {
    setSaid(null);
    const reply = await run(() =>
      api<{ outcome: "saved" | "none" | "down"; records?: number; differences?: object }>(
        `/staff/properties/${id}/land-record/ask`,
        { method: "POST", body: { by } },
      ),
    );
    if (!reply) return;
    if (reply.outcome === "down") {
      return setSaid(
        t(
          "The source does not answer. Try later, or type the record.",
          "स्रोत से जवाब नहीं मिला। बाद में पूछें या रिकॉर्ड लिखें।",
        ),
      );
    }
    if (reply.outcome === "none") {
      return setSaid(t("The source has no record of this number.", "स्रोत के पास इस नंबर का कोई रिकॉर्ड नहीं है।"));
    }
    setSaid(
      Object.keys(reply.differences ?? {}).length
        ? t("Saved. Something differs; it is in the list of cases.", "सहेजा गया। कुछ अलग है; यह मामलों की सूची में है।")
        : t("Saved. It agrees with the listing.", "सहेजा गया। यह विज्ञापन से मेल खाता है।"),
    );
  };
  return (
    <div className={ui.row}>
      {(["khasra", "ulpin"] as const).map((by) => (
        <button key={by} type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={() => ask(by)}>
          {by === "khasra" ? t("Ask the source by khasra", "खसरा से स्रोत से पूछें") : t("Ask by ULPIN", "ULPIN से पूछें")}
        </button>
      ))}
      <Problem error={error} lang={lang} />
      <p role="status">{said}</p>
    </div>
  );
}

export function LandDifferenceRow({ lang, row, done }: { lang: Language; row: Row; done: () => void }) {
  const t = pick(lang);
  const { area: size, landUse, records, old } = row.differences;
  const both = (name: string, value: { record: number | string; listing: number | string }) => {
    const [label, record] = landFact(lang, name, String(value.record));
    const [, listing] = landFact(lang, name, String(value.listing));
    return [label, t(`Record: ${record}. Listing: ${listing}.`, `रिकॉर्ड: ${record}। विज्ञापन: ${listing}।`)] as const;
  };
  return (
    <>
      <h2>{row.typedAddress}</h2>
      <p>
        {t("Source:", "स्रोत:")} {row.source}, {recordDates(lang, { ...row, fetchedAt: row.since })}
      </p>
      <dl className={ui.facts}>
        {[
          size && both("areaSqft", size),
          landUse && both("landUse", landUse),
          records && ([t("Records for this number", "इस नंबर के रिकॉर्ड"), String(records)] as const),
          old && ([t("Old record, dated", "पुराना रिकॉर्ड, तारीख"), day(old, lang)] as const),
        ]
          .filter(Boolean)
          .map(([label, value]) => (
            <Fact key={label} name={label}>
              {value}
            </Fact>
          ))}
      </dl>
      <Decide
        lang={lang}
        path={`/staff/land-records/${row.id}`}
        done={done}
        choices={[{ label: t("I have looked at it", "मैंने देख लिया"), body: {} }]}
      />
    </>
  );
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

interface Partner {
  id: string;
  kind: string;
  name: string;
  licence: string;
  licenceEndsAt: string | null;
  states: string[];
  languages: string[];
  paysUs: boolean;
  active: boolean;
  /** Missing on partners added before contacts were asked. */
  contact: string | null;
}

const listed = (text: string) =>
  text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

export function Professionals({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Partner[] }>("/staff/professionals");
  const kinds: Record<string, string> = { lawyer: t("Lawyer", "वकील"), surveyor: t("Surveyor", "सर्वेयर") };
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return (
    <>
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <ul className={ui.items}>
          {data.items.map((item) => (
            <li key={item.id}>
              <h2>{item.name}</h2>
              <p>
                {kinds[item.kind]}, {item.licence}. {item.states.join(", ")}. {item.languages.join(", ")}.{" "}
                {item.contact}
                {item.paysUs && t(". Pays us.", "। हमें भुगतान करते हैं।")}
              </p>
              <div className={ui.row}>
                {item.licenceEndsAt && (
                  <Badge tone={item.licenceEndsAt < today ? "bad" : "good"}>
                    {t("Licence ends", "लाइसेंस खत्म")} {day(item.licenceEndsAt, lang)}
                  </Badge>
                )}
                {!item.licenceEndsAt && <Badge tone="bad">{t("No end date", "खत्म होने की तारीख नहीं")}</Badge>}
                {!item.contact && <Badge tone="bad">{t("No contact", "कोई संपर्क नहीं")}</Badge>}
                {!item.active && <Badge tone="wait">{t("Off the list", "सूची से हटाया")}</Badge>}
              </div>
              <details>
                <summary>{t("Change", "बदलें")}</summary>
                <PartnerForm lang={lang} partner={item} done={reload} />
              </details>
            </li>
          ))}
        </ul>
      )}
      <h2>{t("Add one after checking the licence", "लाइसेंस जाँचकर जोड़ें")}</h2>
      <PartnerForm lang={lang} done={reload} />
    </>
  );
}

function PartnerForm({ lang, partner, done }: { lang: Language; partner?: Partner; done: () => void }) {
  const t = pick(lang);
  const first = () => ({
    kind: partner?.kind ?? "lawyer",
    name: partner?.name ?? "",
    licence: partner?.licence ?? "",
    licenceEndsAt: partner?.licenceEndsAt ?? "",
    contact: partner?.contact ?? "",
    states: partner?.states.join(", ") ?? "CG",
    languages: partner?.languages.join(", ") ?? "hi, en",
    reason: "",
    paysUs: partner?.paysUs ?? false,
    active: partner?.active ?? true,
  });
  const [form, setForm] = useState(first);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  type TextKey = "name" | "licence" | "licenceEndsAt" | "contact" | "states" | "languages" | "reason";
  const field = (key: TextKey, label: string, more: { type?: string; help?: string; required?: boolean } = {}) => (
    <Field label={label} help={more.help}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          type={more.type ?? "text"}
          required={more.required ?? true}
          minLength={key === "reason" ? 5 : undefined}
          maxLength={key === "reason" ? 500 : undefined}
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const tick = (key: "paysUs" | "active", label: string) => (
    <label className={ui.tick}>
      <input
        type="checkbox"
        checked={form[key]}
        onChange={(event) => setForm({ ...form, [key]: event.target.checked })}
      />
      <span>{label}</span>
    </label>
  );
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const { active, contact, states, languages, ...rest } = form;
    const body = {
      ...rest,
      states: listed(states.toUpperCase()),
      languages: listed(languages.toLowerCase()),
      ...(contact.trim() && { contact: contact.trim() }),
      ...(partner && { active }),
    };
    const path = partner ? `/staff/professionals/${partner.id}` : "/staff/professionals";
    if (await run(() => api(path, { method: partner ? "PATCH" : "POST", body }))) {
      setSaved(true);
      setForm(partner ? { ...form, reason: "" } : first());
      done();
    }
  };
  return (
    <form className={ui.stack} onSubmit={save}>
      <div className={ui.two}>
        <Field label={t("Work", "काम")}>
          {(props) => (
            <select {...props} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
              <option value="lawyer">{t("Lawyer", "वकील")}</option>
              <option value="surveyor">{t("Surveyor", "सर्वेयर")}</option>
            </select>
          )}
        </Field>
        {field("name", t("Name", "नाम"))}
        {field("licence", t("Licence number", "लाइसेंस नंबर"))}
        {field("licenceEndsAt", t("Licence ends on", "लाइसेंस कब खत्म होगा"), { type: "date" })}
        {field("contact", t("Mobile number or email", "मोबाइल नंबर या ईमेल"), {
          required: !partner || !!partner.contact,
        })}
        {field("states", t("State codes", "राज्य कोड"), { help: t("With commas", "कॉमा के साथ") })}
        {field("languages", t("Language codes", "भाषा कोड"), {
          help: t("With commas, such as hi, en", "कॉमा के साथ, जैसे hi, en"),
        })}
        {field("reason", t("How you checked", "कैसे जाँचा"))}
      </div>
      {tick("paysUs", t("Pays us for introductions (shown to people)", "परिचय के लिए हमें भुगतान करते हैं (लोगों को दिखेगा)"))}
      {partner && tick("active", t("On the list", "सूची में है"))}
      <Problem error={error} lang={lang} />
      <button type="submit" className={ui.button} disabled={busy}>
        {partner ? t("Save the changes", "बदलाव सहेजें") : t("Add", "जोड़ें")}
      </button>
      <p role="status">{saved && t("Saved.", "सहेजा गया।")}</p>
    </form>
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
  const priceFault =
    form.price.trim() && parseMoney(form.price) === null
      ? t("Write an amount, such as 5000", "रकम लिखें, जैसे 5000")
      : undefined;
  const field = (key: keyof typeof form, label: string, type = "text", required = true) => (
    <Field label={label} fault={key === "price" ? priceFault : undefined}>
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
    if (priceFault) return;
    const body = {
      name: form.name,
      pricePaise: parseMoney(form.price),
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
