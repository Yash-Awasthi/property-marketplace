"use client";

import { type FormEvent, useEffect, useState } from "react";
import { DocumentUpload } from "@/components/document-upload";
import { Badge, Field, Problem, toneOf, Waiting } from "@/components/forms";
import { Scroll } from "@/components/scroll";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { day, dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { checkName, pick, statusName } from "@/lib/text";
import type { Me } from "@/lib/types";
import type { SectionProps } from "../[[...path]]/page";

export function Settings({ lang }: SectionProps) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  if (!me.data) return <Waiting error={me.error} lang={lang} retry={me.reload} />;
  return (
    <>
      <h1>{t("Settings", "सेटिंग")}</h1>
      <IncidentNotes lang={lang} />
      <Profile lang={lang} me={me.data} />
      <Identity lang={lang} me={me.data} reload={me.reload} />
      <Alerts lang={lang} />
      <Consents lang={lang} />
      <Passkeys lang={lang} />
      <Sessions lang={lang} />
      <Nominee lang={lang} />
      <Data lang={lang} />
    </>
  );
}

function Profile({ lang, me }: { lang: Language; me: Me }) {
  const t = pick(lang);
  const [name, setName] = useState(me.name);
  const [from, setFrom] = useState(String(me.quietFrom));
  const [to, setTo] = useState(String(me.quietTo));
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  const hourName = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const body = { name, language: lang, quietFrom: Number(from), quietTo: Number(to) };
    if (await run(() => api("/me", { method: "PATCH", body }))) setSaved(true);
  };
  return (
    <section className={ui.section}>
      <h2>{t("Profile", "प्रोफ़ाइल")}</h2>
      <form className={ui.stack} onSubmit={save} onChange={() => setSaved(false)}>
        <Field label={t("Name", "नाम")}>
          {(field) => (
            <input
              {...field}
              className={ui.input}
              required
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <div className={ui.two}>
          <Field label={t("No calls from", "कॉल नहीं, इस समय से")}>
            {(field) => (
              <select {...field} value={from} onChange={(event) => setFrom(event.target.value)}>
                {hours.map((hour) => (
                  <option key={hour} value={hour}>
                    {hourName(hour)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t("Until", "इस समय तक")}>
            {(field) => (
              <select {...field} value={to} onChange={(event) => setTo(event.target.value)}>
                {hours.map((hour) => (
                  <option key={hour} value={hour}>
                    {hourName(hour)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <p className={ui.help}>
          {t("Saving also sets the language of notices to English.", "सहेजने पर सूचनाओं की भाषा भी हिंदी हो जाएगी।")}
        </p>
        <Problem error={error} lang={lang} />
        <div className={ui.row}>
          <button type="submit" className={ui.button} disabled={busy}>
            {t("Save", "सहेजें")}
          </button>
          <span role="status">{saved && t("Saved.", "सहेजा गया।")}</span>
        </div>
      </form>
    </section>
  );
}

function Identity({ lang, me, reload }: { lang: Language; me: Me; reload: () => void }) {
  const t = pick(lang);
  const check = me.checks.find((item) => item.kind === "identity");
  return (
    <section className={ui.section} id="identity">
      <h2>{t("Identity check", "पहचान की जाँच")}</h2>
      <p className={ui.lead}>
        {t(
          "Needed before calls, visits and selling. Any government identity card works, and Aadhaar is not required.",
          "कॉल, विज़िट और बेचने से पहले ज़रूरी। कोई भी सरकारी पहचान पत्र चलेगा, आधार ज़रूरी नहीं।",
        )}
      </p>
      {me.checks.length > 0 && (
        <ul className={ui.items}>
          {me.checks.map((item) => (
            <li key={item.kind}>
              <div className={`${ui.row} ${ui.between}`}>
                <strong>{checkName(lang, item.kind)}</strong>
                <Badge tone={toneOf(item.result)}>{statusName(lang, item.result)}</Badge>
              </div>
              {item.expiresAt && (
                <p className={ui.help}>
                  {t("Valid until", "मान्य तब तक")} {day(item.expiresAt, lang)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {check?.result !== "passed" && check?.result !== "pending" && (
        <DocumentUpload
          lang={lang}
          kind="identity"
          label={t("Identity card", "पहचान पत्र")}
          onUploaded={async (documentId) => {
            await api("/me/verifications", { method: "POST", body: { kind: "identity", documentId } });
            reload();
          }}
        />
      )}
    </section>
  );
}

function Alerts({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload, setData } = useLoad<{ topics: Record<string, string[]> }>("/me/notification-choices");
  const features = useLoad<{ pushKey: string | null }>("/features");
  const [push, setPush] = useState<"unknown" | "off" | "on" | "refused">("unknown");
  const action = useAction();
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    navigator.serviceWorker.getRegistration().then(async (registration) => {
      setPush((await registration?.pushManager.getSubscription()) ? "on" : "off");
    });
  }, []);
  const topics: [string, string][] = [
    ["security", t("Security", "सुरक्षा")],
    ["messages", t("Messages and calls", "संदेश और कॉल")],
    ["visits", t("Visits", "विज़िट")],
    ["offers", t("My offers", "मेरे प्रस्ताव")],
    ["alerts", t("Saved searches", "सहेजी हुई खोजें")],
    ["complaints", t("Reports", "शिकायतें")],
  ];
  const channels: [string, string][] = [
    ["site", t("On this site", "इस साइट पर")],
    ["browser", t("Browser", "ब्राउज़र")],
    ["sms", "SMS"],
    ["email", t("Email", "ईमेल")],
  ];
  const allow = () =>
    action.run(async () => {
      if ((await Notification.requestPermission()) !== "granted") {
        setPush("refused");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: features.data!.pushKey!,
      });
      const { endpoint, keys } = subscription.toJSON();
      await api("/me/push-subscriptions", { method: "POST", body: { endpoint, keys } });
      setPush("on");
    });
  return (
    <section className={ui.section}>
      <h2>{t("How to tell you", "आपको कैसे बताएँ")}</h2>
      {features.data?.pushKey && push === "off" && (
        <div>
          <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={action.busy} onClick={allow}>
            {t("Allow notices in this browser", "इस ब्राउज़र में सूचनाएँ आने दें")}
          </button>
        </div>
      )}
      {push === "refused" && (
        <p>
          {t(
            "The browser refused. You can change this in its site settings.",
            "ब्राउज़र ने मना किया। आप इसे उसकी साइट सेटिंग में बदल सकते हैं।",
          )}
        </p>
      )}
      <Problem error={action.error} lang={lang} />
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <Scroll label={t("How to tell you", "आपको कैसे बताएँ")}>
          <table className={ui.table}>
            <thead>
              <tr>
                <th scope="col">{t("About", "किस बारे में")}</th>
                {channels.map(([key, name]) => (
                  <th key={key} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {topics.map(([topic, name]) => (
                <tr key={topic}>
                  <th scope="row">{name}</th>
                  {channels.map(([channel, channelName]) => (
                    <td key={channel}>
                      <input
                        type="checkbox"
                        style={{ width: 22, height: 22 }}
                        aria-label={`${name}: ${channelName}`}
                        checked={data.topics[topic]?.includes(channel) ?? false}
                        // Security notices on the site always stay on.
                        disabled={action.busy || (topic === "security" && channel === "site")}
                        onChange={async (event) => {
                          const choices = [{ topic, channel, enabled: event.target.checked }];
                          const next = await action.run(() =>
                            api<{ topics: Record<string, string[]> }>("/me/notification-choices", {
                              method: "PUT",
                              body: { choices },
                            }),
                          );
                          if (next) setData(next);
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
    </section>
  );
}

function Consents({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, reload } = useLoad<{ items: { purpose: string; given: boolean }[] }>("/me/consents");
  const { busy, error, run } = useAction();
  const names: Record<string, string> = {
    alerts: t("Tell me about properties that match my searches", "मेरी खोज से मेल खाती संपत्तियों के बारे में बताएँ"),
    marketing: t("Tell me about new services", "नई सेवाओं के बारे में बताएँ"),
  };
  return (
    <section className={ui.section}>
      <h2>{t("Privacy choices", "निजता के विकल्प")}</h2>
      <Problem error={error} lang={lang} />
      {data?.items
        .filter((item) => names[item.purpose])
        .map((item) => (
          <label key={item.purpose} className={ui.tick}>
            <input
              type="checkbox"
              checked={item.given}
              disabled={busy}
              onChange={(event) =>
                run(async () => {
                  await api("/me/consents", {
                    method: "POST",
                    body: { purpose: item.purpose, given: event.target.checked },
                  });
                  reload();
                })
              }
            />
            <span>{names[item.purpose]}</span>
          </label>
        ))}
    </section>
  );
}

function Passkeys({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, reload } = useLoad<{ items: { id: string; name: string; createdAt: string }[] }>("/auth/passkeys");
  const { busy, error, run } = useAction();
  const add = () =>
    run(async () => {
      const { startRegistration } = await import("@simplewebauthn/browser");
      const optionsJSON = await api<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/auth/passkeys/new", {
        method: "POST",
        body: {},
      });
      const answer = await startRegistration({ optionsJSON }).catch(() => null);
      if (!answer) return;
      const name = /Android|iPhone|iPad|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0] ?? "Browser";
      await api("/auth/passkeys", { method: "POST", body: { name, answer } });
      reload();
    });
  return (
    <section className={ui.section}>
      <h2>{t("Passkeys", "पासकी")}</h2>
      <p className={ui.lead}>
        {t(
          "Sign in with your fingerprint, face or screen lock. A false site cannot steal it.",
          "फ़िंगरप्रिंट, चेहरे या स्क्रीन लॉक से साइन इन करें। नकली साइट इसे चुरा नहीं सकती।",
        )}
      </p>
      <ul className={ui.items}>
        {data?.items.map((item) => (
          <li key={item.id}>
            <div className={`${ui.row} ${ui.between}`}>
              {item.name}, {day(item.createdAt, lang)}
              <button
                type="button"
                className={`${ui.button} ${ui.danger}`}
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api(`/auth/passkeys/${item.id}`, { method: "DELETE" });
                    reload();
                  })
                }
              >
                {t("Remove", "हटाएँ")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      <Problem error={error} lang={lang} />
      <div>
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={add}>
          {t("Add a passkey", "पासकी जोड़ें")}
        </button>
      </div>
    </section>
  );
}

function Sessions({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, reload } = useLoad<{
    items: { id: string; device: string | null; createdAt: string; current: boolean }[];
  }>("/auth/sessions");
  const { busy, error, run } = useAction();
  const end = (id: string) =>
    run(async () => {
      await api(`/auth/sessions/${id}`, { method: "DELETE" });
      if (id === "current") location.assign(`/${lang}`);
      else reload();
    });
  const short = (device: string | null) =>
    [
      /Edg|Chrome|Firefox|Safari/.exec(device ?? "")?.[0],
      /Android|iPhone|iPad|Windows|Mac OS|Linux/.exec(device ?? "")?.[0],
    ]
      .filter(Boolean)
      .join(", ") || t("Unknown device", "अनजान उपकरण");
  return (
    <section className={ui.section}>
      <h2>{t("Where you are signed in", "आप कहाँ साइन इन हैं")}</h2>
      <Problem error={error} lang={lang} />
      <ul className={ui.items}>
        {data?.items.map((item) => (
          <li key={item.id}>
            <div className={`${ui.row} ${ui.between}`}>
              <span>
                {short(item.device)}, {day(item.createdAt, lang)}{" "}
                {item.current && <Badge tone="good">{t("This one", "यही")}</Badge>}
              </span>
              <button
                type="button"
                className={`${ui.button} ${ui.quiet}`}
                disabled={busy}
                onClick={() => end(item.current ? "current" : item.id)}
              >
                {t("Sign out", "साइन आउट")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Shown only to people whose data was in an incident, in the words written for them. */
function IncidentNotes({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data } = useLoad<{ items: { number: number; toldAt: string; messageEn: string; messageHi: string }[] }>(
    "/me/incidents",
  );
  if (!data?.items.length) return null;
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

interface NomineeData {
  name: string;
  relation: string;
  contact: string;
}

function Nominee({ lang }: { lang: Language }) {
  const { data, error, reload } = useLoad<{ nominee: NomineeData | null }>("/me/nominee");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return <NomineeForm key={JSON.stringify(data.nominee)} lang={lang} saved={data.nominee} reload={reload} />;
}

function NomineeForm({ lang, saved, reload }: { lang: Language; saved: NomineeData | null; reload: () => void }) {
  const t = pick(lang);
  const [form, setForm] = useState(saved ?? { name: "", relation: "", contact: "" });
  const { busy, error, run } = useAction();
  const field = (key: keyof NomineeData, label: string, maxLength: number) => (
    <Field label={label}>
      {(props) => (
        <input
          {...props}
          className={ui.input}
          required
          maxLength={maxLength}
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  const save = (event: FormEvent) => {
    event.preventDefault();
    const { name, relation, contact } = form;
    return run(async () => {
      await api("/me/nominee", { method: "PUT", body: { name, relation, contact } });
      reload();
    });
  };
  return (
    <section className={ui.section} id="nominee">
      <h2>{t("Your nominee", "आपका नामित व्यक्ति")}</h2>
      <p className={ui.lead}>
        {t(
          "This person may use your data rights if you die or cannot act yourself. Tell them that you chose them. Nobody else sees this.",
          "आपकी मृत्यु होने या आपके असमर्थ होने पर यह व्यक्ति आपके डेटा अधिकार इस्तेमाल कर सकता है। उन्हें बता दें कि आपने उन्हें चुना है। यह किसी और को नहीं दिखता।",
        )}
      </p>
      <form className={ui.stack} onSubmit={save}>
        <div className={ui.two}>
          {field("name", t("Nominee’s name", "नामित व्यक्ति का नाम"), 80)}
          {field("relation", t("Relation to you", "आपसे रिश्ता"), 60)}
          {field("contact", t("Their mobile number or email", "उनका मोबाइल नंबर या ईमेल"), 120)}
        </div>
        <Problem error={error} lang={lang} />
        <div className={ui.row}>
          <button type="submit" className={ui.button} disabled={busy}>
            {saved ? t("Change the nominee", "नामित व्यक्ति बदलें") : t("Save the nominee", "नामित व्यक्ति सहेजें")}
          </button>
          {saved && (
            <button
              type="button"
              className={`${ui.button} ${ui.danger}`}
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api("/me/nominee", { method: "DELETE" });
                  reload();
                })
              }
            >
              {t("Remove the nominee", "नामित व्यक्ति हटाएँ")}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function Data({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [sure, setSure] = useState(false);
  const download = () =>
    run(async () => {
      const copy = await api("/me/data");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(copy, null, 2)], { type: "application/json" }));
      link.download = "my-data.json";
      link.click();
      URL.revokeObjectURL(link.href);
    });
  return (
    <section className={ui.section}>
      <h2>{t("Your data", "आपका डेटा")}</h2>
      <Problem error={error} lang={lang} />
      <div>
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={download}>
          {t("Download a copy", "प्रति डाउनलोड करें")}
        </button>
      </div>
      <h3>{t("Delete my account", "मेरा खाता मिटाएँ")}</h3>
      <p className={ui.lead}>
        {t(
          "Your offers close at once and your name disappears. The law makes us keep your encrypted number and records of deals for one year. After that they are erased.",
          "आपके प्रस्ताव तुरंत बंद हो जाते हैं और नाम हट जाता है। कानून के अनुसार हमें आपका एन्क्रिप्टेड नंबर और सौदों का रिकॉर्ड एक साल रखना होता है। उसके बाद वे मिट जाते हैं।",
        )}
      </p>
      <label className={ui.tick}>
        <input type="checkbox" checked={sure} onChange={(event) => setSure(event.target.checked)} />
        <span>{t("I understand that this cannot be undone.", "मैं समझता/समझती हूँ कि यह वापस नहीं होगा।")}</span>
      </label>
      <div>
        <button
          type="button"
          className={`${ui.button} ${ui.danger}`}
          disabled={busy || !sure}
          onClick={async () => {
            if (await run(() => api("/me/data-requests", { method: "POST", body: { kind: "delete" } })))
              location.assign(`/${lang}`);
          }}
        >
          {t("Delete my account", "मेरा खाता मिटाएँ")}
        </button>
      </div>
    </section>
  );
}
