"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, dayTime } from "@/lib/format";
import { leaving } from "@/lib/leaving";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Me } from "@/lib/types";

/** Shown only to people whose data was in an incident, in the words written for them. */
export function IncidentNotes({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{
    items: { number: number; toldAt: string; messageEn: string; messageHi: string }[];
  }>("/me/incidents");
  if (!data) return error && <Waiting error={error} lang={lang} retry={reload} />;
  if (!data.items.length) return null;
  return (
    <section className={ui.section}>
      <h2>{t("About the safety of your data", "आपके डेटा की सुरक्षा के बारे में")}</h2>
      {data.items.map((item) => (
        <div key={item.number} className={`${ui.note} ${ui.alarm}`}>
          <p>{lang === "hi" ? item.messageHi : item.messageEn}</p>
          <p className={ui.help}>{dayTime(item.toldAt, lang)}</p>
        </div>
      ))}
    </section>
  );
}

interface DataRequest {
  id: string;
  kind: string;
  createdAt: string;
  dueAt: string;
  completedAt: string | null;
  result: "applied" | "refused" | null;
  note: string | null;
  field?: string;
  value?: string;
  ready: boolean;
  fileReadyAt: string | null;
  fileEndsAt: string | null;
  leftOut: { en: string; hi: string }[] | null;
}

interface Requests {
  lang: Language;
  items: DataRequest[];
  reload: () => void;
}

export function Data({ lang, me }: { lang: Language; me: Me }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: DataRequest[] }>("/me/data-requests");
  return (
    <section className={ui.section} id="data">
      <h2>{t("Your data", "आपका डेटा")}</h2>
      {data ? (
        <>
          <Copy lang={lang} items={data.items} reload={reload} />
          <Correction lang={lang} items={data.items} reload={reload} me={me} />
        </>
      ) : (
        <Waiting error={error} lang={lang} retry={reload} />
      )}
      <Deletion lang={lang} />
    </section>
  );
}

function Copy({ lang, items, reload }: Requests) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const latest = items.find((item) => item.kind === "download");
  const making = Boolean(latest && !latest.ready && !latest.completedAt && !latest.fileReadyAt);
  useEffect(() => {
    if (!making) return;
    const timer = setInterval(reload, 10_000);
    return () => clearInterval(timer);
  }, [making, reload]);
  const ask = () =>
    run(async () => {
      await api("/me/data-requests", { method: "POST", body: { kind: "download" } });
      reload();
    });
  const open = () =>
    run(async () => {
      const { url } = await api<{ url: string }>(`/me/data-requests/${latest!.id}/link`);
      location.assign(url);
    });
  return (
    <>
      <h3>{t("A copy of your data", "आपके डेटा की प्रति")}</h3>
      {making && (
        <p role="status">
          {t(
            "Your copy is being made. It takes a few minutes. You can leave this page.",
            "आपकी प्रति बन रही है। इसमें कुछ मिनट लगते हैं। आप यह पेज छोड़ सकते हैं।",
          )}
        </p>
      )}
      {latest?.ready && latest.fileEndsAt && (
        <p role="status">
          {t("Your copy is ready. You can open it until", "आपकी प्रति तैयार है। इसे तब तक खोल सकते हैं:")}{" "}
          {dayTime(latest.fileEndsAt, lang)}
        </p>
      )}
      {latest && !latest.ready && !making && (
        <p>{t("The last copy has ended. Ask for a new one.", "पिछली प्रति का समय खत्म हो गया। नई माँगें।")}</p>
      )}
      {latest?.ready && latest.leftOut && latest.leftOut.length > 0 && (
        <>
          <p>{t("Not in the file:", "फ़ाइल में ये नहीं हैं:")}</p>
          <ul>
            {latest.leftOut.map((line) => (
              <li key={line.en}>{t(line.en, line.hi)}</li>
            ))}
          </ul>
        </>
      )}
      <Problem error={error} lang={lang} />
      <div className={ui.row}>
        {latest?.ready && (
          <button type="button" className={ui.button} disabled={busy} onClick={open}>
            {t("Download the copy", "प्रति डाउनलोड करें")}
          </button>
        )}
        {!making && (
          <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={ask}>
            {t("Ask for a copy", "प्रति माँगें")}
          </button>
        )}
      </div>
    </>
  );
}

const FIELD_CHECKS = [
  ["rera_agent_number", "rera_agent"],
  ["business_number", "business"],
] as const;

function Correction({ lang, items, reload, me }: Requests & { me: Me }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [field, setField] = useState("name");
  const [value, setValue] = useState("");
  const [details, setDetails] = useState("");
  const names: Record<string, string> = {
    name: t("Name", "नाम"),
    rera_agent_number: t("Broker’s RERA number", "ब्रोकर का रेरा नंबर"),
    business_number: t("Business registration number", "कारोबार का पंजीकरण नंबर"),
  };
  const offered = [
    "name",
    ...FIELD_CHECKS.filter(([, kind]) => me.checks.some((c) => c.kind === kind && c.state !== "revoked")).map(
      ([key]) => key,
    ),
  ];
  const state = (item: DataRequest) => {
    if (!item.completedAt)
      return `${t("Waiting. We answer by", "इंतज़ार में। जवाब इस तारीख तक:")} ${day(item.dueAt, lang)}`;
    if (item.result === "applied") return t("Corrected.", "सुधार दिया गया।");
    if (item.result === "refused") return t("Not accepted.", "स्वीकार नहीं हुआ।");
    return t("Answered.", "जवाब दिया गया।");
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    await run(async () => {
      await api("/me/data-requests", { method: "POST", body: { kind: "correct", field, value, details } });
      setValue("");
      setDetails("");
      reload();
    });
  };
  const asked = items.filter((item) => item.kind === "correct");
  return (
    <>
      <h3>{t("Correct something", "कुछ सुधरवाएँ")}</h3>
      <p className={ui.lead}>
        {t(
          "For what you cannot change yourself. Our staff check it and answer.",
          "जो आप खुद नहीं बदल सकते, उसके लिए। हमारे कर्मचारी जाँचकर जवाब देते हैं।",
        )}
      </p>
      {asked.length > 0 && (
        <ul className={ui.items}>
          {asked.map((item) => (
            <li key={item.id}>
              <strong>{names[item.field ?? ""] ?? t("Correction", "सुधार")}</strong>
              {item.value && `: ${item.value}`}
              <p className={ui.help}>
                {state(item)}
                {item.completedAt && item.note && ` ${item.note}`}
              </p>
            </li>
          ))}
        </ul>
      )}
      <form className={ui.stack} onSubmit={send}>
        <Field label={t("What is wrong", "क्या गलत है")} fault={error?.fields.field}>
          {(props) => (
            <select {...props} value={field} onChange={(event) => setField(event.target.value)}>
              {offered.map((key) => (
                <option key={key} value={key}>
                  {names[key]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t("The right value", "सही जानकारी")} fault={error?.fields.value}>
          {(props) => (
            <input
              {...props}
              className={ui.input}
              required
              maxLength={80}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          )}
        </Field>
        <Field label={t("Anything we should know (optional)", "और कुछ बताना हो (वैकल्पिक)")}>
          {(props) => (
            <textarea
              {...props}
              className={ui.input}
              maxLength={2000}
              value={details}
              onChange={(event) => setDetails(event.target.value)}
            />
          )}
        </Field>
        <Problem error={error} lang={lang} />
        <div>
          <button type="submit" className={`${ui.button} ${ui.quiet}`} disabled={busy}>
            {t("Ask for the correction", "सुधार माँगें")}
          </button>
        </div>
      </form>
    </>
  );
}

function Deletion({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [sure, setSure] = useState(false);
  const [deleteAfter, setDeleteAfter] = useState<string | null>(null);
  const remove = async () => {
    leaving.now = true;
    const saved = await run(() =>
      api<{ deleteAfter: string }>("/me/data-requests", { method: "POST", body: { kind: "delete" } }),
    );
    leaving.now = Boolean(saved);
    if (saved) setDeleteAfter(saved.deleteAfter);
  };
  return (
    <>
      <h3>{t("Delete my account", "मेरा खाता मिटाएँ")}</h3>
      {deleteAfter ? (
        <div className={ui.note} role="status">
          <p>
            {t("Your account will be deleted on", "आपका खाता इस समय मिटेगा:")} {dayTime(deleteAfter, lang)}
          </p>
          <p>
            {t(
              "You are signed out everywhere. To keep the account, sign in before then.",
              "आप हर जगह से साइन आउट हो गए हैं। खाता रखना हो तो उससे पहले साइन इन करें।",
            )}
          </p>
          <a href={`/${lang}`}>{t("Go to the first page", "पहले पेज पर जाएँ")}</a>
        </div>
      ) : (
        <>
          <p>
            <strong>{t("At once", "तुरंत")}</strong>:{" "}
            {t(
              "your offers, their pages and photos leave public view, and you are signed out everywhere. For seven days you can keep the account by signing in again.",
              "आपके प्रस्ताव, उनके पेज और फ़ोटो सबकी नज़र से हट जाते हैं, और आप हर जगह से साइन आउट हो जाते हैं। सात दिन तक दोबारा साइन इन करके खाता रखा जा सकता है।",
            )}
          </p>
          <p>
            <strong>{t("After seven days, erased", "सात दिन बाद मिट जाता है")}</strong>:{" "}
            {t(
              "your name, photos and videos, offer descriptions, saved properties and searches, passkeys and notice choices.",
              "आपका नाम, फ़ोटो और वीडियो, प्रस्तावों का विवरण, सहेजी हुई संपत्तियाँ और खोजें, पासकी और सूचना के विकल्प।",
            )}
          </p>
          <p>
            <strong>{t("Kept, and why", "क्या रहता है, और क्यों")}</strong>:
          </p>
          <ul>
            <li>
              {t(
                "Your number and email, encrypted, your identity check, consents and nominee: one year, because the law asks for a year of records.",
                "आपका नंबर और ईमेल (एन्क्रिप्टेड), पहचान की जाँच, सहमतियाँ और नामित व्यक्ति: एक साल, क्योंकि कानून एक साल का रिकॉर्ड माँगता है।",
              )}
            </li>
            <li>
              {t(
                "Chats: until a year after their last message, because they belong to the other person too.",
                "बातचीत: आखिरी संदेश के एक साल बाद तक, क्योंकि वह दूसरे व्यक्ति की भी है।",
              )}
            </li>
            <li>{t("Payments and invoices: as long as tax law asks.", "भुगतान और बिल: जब तक कर कानून कहता है।")}</li>
            <li>
              {t(
                "Records of staff decisions and legal orders, and anything in an open complaint or dispute: until they are no longer needed.",
                "कर्मचारियों के फ़ैसलों और कानूनी आदेशों का रिकॉर्ड, और खुली शिकायत या विवाद से जुड़ी चीज़ें: जब तक उनकी ज़रूरत है।",
              )}
            </li>
          </ul>
          <label className={ui.tick}>
            <input type="checkbox" checked={sure} onChange={(event) => setSure(event.target.checked)} />
            <span>{t("I have read what is erased and what is kept.", "क्या मिटेगा और क्या रहेगा, मैंने पढ़ लिया है।")}</span>
          </label>
          <Problem error={error} lang={lang} />
          <div>
            <button type="button" className={`${ui.button} ${ui.danger}`} disabled={busy || !sure} onClick={remove}>
              {t("Delete my account", "मेरा खाता मिटाएँ")}
            </button>
          </div>
        </>
      )}
    </>
  );
}
