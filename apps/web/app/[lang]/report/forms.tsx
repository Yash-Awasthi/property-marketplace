"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { type ComplaintReply, ComplaintView, InCharge, ReportAdditions } from "@/components/complaint";
import { Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { signInPath, useAction, useKept, useLoad } from "@/components/use";
import { api, looksSignedIn } from "@/lib/api";
import { day, dayTime } from "@/lib/format";
import { type Language, SITE_NAME } from "@/lib/site";
import { CATEGORIES, categoryName, pick, staffReason, statusName } from "@/lib/text";
import type { Me } from "@/lib/types";

interface Made {
  number: number;
  code: string;
  category: string;
  description: string;
  subjectType: string;
  subjectId?: string;
  desk: "urgent" | "complaints" | "appeals";
  officer: string | null;
  createdAt: string;
  acknowledgeBy: string;
  resolveBy: string;
}

/** Null until the browser has looked, so the first picture is the same as the server's. */
function useSignedIn() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => setSignedIn(looksSignedIn()), []);
  return signedIn;
}

function save(name: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function copyOf(lang: Language, made: Made) {
  const t = pick(lang);
  return [
    `${SITE_NAME}: ${t("copy of your report", "आपकी शिकायत की प्रति")}`,
    `${t("Report number", "शिकायत नंबर")}: ${made.number}`,
    `${t("Code", "कोड")}: ${made.code}`,
    `${t("Sent", "भेजी गई")}: ${dayTime(made.createdAt, lang)}`,
    `${t("What is wrong", "क्या गलत है")}: ${categoryName(lang, made.category)}`,
    `${t("About", "किसके बारे में")}: ${[made.subjectType, made.subjectId].filter(Boolean).join(" ")}`,
    `${t("First answer by", "पहला जवाब")}: ${dayTime(made.acknowledgeBy, lang)}`,
    `${t("Decision by", "फ़ैसला")}: ${dayTime(made.resolveBy, lang)}`,
    ...(made.officer ? [`${t("Grievance officer", "शिकायत अधिकारी")}: ${made.officer}`] : []),
    "",
    made.description,
  ].join("\n");
}

function Receipt({ lang, made }: { lang: Language; made: Made }) {
  const t = pick(lang);
  const signedIn = useSignedIn();
  return (
    <div className={`${ui.stack} ${ui.section}`}>
      <div className={`${ui.note} ${ui.good}`} role="status">
        <p>
          <strong>
            {t("Your report number is", "आपकी शिकायत का नंबर है")} {made.number}
          </strong>
        </p>
        <p>
          {t("First answer by", "पहला जवाब")} {dayTime(made.acknowledgeBy, lang)}. {t("Decision by", "फ़ैसला")}{" "}
          {dayTime(made.resolveBy, lang)}.
        </p>
        <p>
          <InCharge lang={lang} desk={made.desk} officer={made.officer} />
        </p>
        <p>
          {t("Without an account, keep this code to follow it:", "खाता न हो तो स्थिति देखने के लिए यह कोड रखें:")}{" "}
          <code>{made.code}</code>
        </p>
      </div>
      <p>{made.description}</p>
      <div>
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          onClick={() => save(`report-${made.number}.txt`, copyOf(lang, made))}
        >
          {t("Save a copy", "प्रति सहेजें")}
        </button>
      </div>
      {signedIn === false && (
        <p className={ui.help}>
          {t(
            "Files can be added only to a report made while signed in.",
            "फ़ाइलें केवल साइन इन करके की गई शिकायत में जुड़ती हैं।",
          )}
        </p>
      )}
      <ReportAdditions lang={lang} number={made.number} code={made.code} files={signedIn === true} />
    </div>
  );
}

export function ReportForm({ lang, subject }: { lang: Language; subject: { type: string; id: string } | null }) {
  const t = pick(lang);
  const [form, setForm, forget] = useKept(`report:${subject?.id ?? "service"}`, {
    category: subject ? "fake_listing" : "service",
    description: "",
  });
  const [made, setMade] = useState<Made | null>(null);
  const signedIn = useSignedIn();
  const { busy, error, run } = useAction();

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const reply = await run(() =>
      api<Made>("/complaints", {
        method: "POST",
        body: { ...form, subjectType: subject?.type ?? "service", ...(subject && { subjectId: subject.id }) },
      }),
    );
    if (reply) {
      forget();
      setMade(reply);
    }
  };

  if (made) return <Receipt lang={lang} made={made} />;
  // Only the two in a chat can see a message.
  if (subject?.type === "message" && signedIn === false) {
    return (
      <p className={`${ui.note} ${ui.section}`}>
        {t("Sign in to report a message.", "संदेश की शिकायत के लिए साइन इन करें।")}{" "}
        <a
          href={`/${lang}/sign-in`}
          onClick={(event) => {
            event.currentTarget.href = signInPath(lang);
          }}
        >
          {t("Sign in", "साइन इन करें")}
        </a>
      </p>
    );
  }
  return (
    <form className={`${ui.stack} ${ui.section}`} onSubmit={send}>
      <Field label={t("What is wrong?", "क्या गलत है?")}>
        {(field) => (
          <select
            {...field}
            value={form.category}
            onChange={(event) => setForm({ ...form, category: event.target.value })}
          >
            {Object.keys(CATEGORIES).map((key) => (
              <option key={key} value={key}>
                {categoryName(lang, key)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={t("Tell us what happened", "क्या हुआ, बताइए")}
        help={t("Do not write passwords, codes or card numbers.", "पासवर्ड, कोड या कार्ड नंबर न लिखें।")}
      >
        {(field) => (
          <textarea
            {...field}
            required
            minLength={5}
            maxLength={5000}
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
          />
        )}
      </Field>
      <Problem error={error} lang={lang} />
      <button type="submit" className={ui.button} disabled={busy}>
        {busy ? t("Sending", "भेजा जा रहा है") : t("Send the report", "शिकायत भेजें")}
      </button>
    </form>
  );
}

function Followed({ lang, number, code }: { lang: Language; number: number; code: string }) {
  const signedIn = useSignedIn();
  const query = code ? `?code=${encodeURIComponent(code)}` : "";
  const { data, error, reload } = useLoad<ComplaintReply>(`/complaints/${number}${query}`);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  return (
    <div className={ui.stack}>
      <ComplaintView lang={lang} complaint={data} />
      {data.canAdd && (
        <ReportAdditions
          lang={lang}
          number={number}
          code={code || undefined}
          files={signedIn === true}
          onAdded={reload}
        />
      )}
    </div>
  );
}

export function FollowForm({ lang }: { lang: Language }) {
  const t = pick(lang);
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const [asked, setAsked] = useState<{ number: number; code: string; round: number } | null>(null);
  return (
    <>
      <form
        className={ui.stack}
        onSubmit={(event) => {
          event.preventDefault();
          setAsked({ number: Number(number) || 0, code: code.trim(), round: (asked?.round ?? 0) + 1 });
        }}
      >
        <div className={ui.two}>
          <Field label={t("Report number", "शिकायत नंबर")}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                inputMode="numeric"
                required
                value={number}
                onChange={(event) => setNumber(event.target.value)}
              />
            )}
          </Field>
          <Field label={t("Code", "कोड")}>
            {(field) => (
              <input
                {...field}
                className={ui.input}
                autoComplete="off"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            )}
          </Field>
        </div>
        <button type="submit" className={`${ui.button} ${ui.quiet}`}>
          {t("Show", "देखें")}
        </button>
      </form>
      {asked && <Followed key={asked.round} lang={lang} number={asked.number} code={asked.code} />}
    </>
  );
}

const REASONS: Record<string, readonly [en: string, hi: string]> = {
  payment_requests: [
    "Several of your messages asked for money in a way we warn about.",
    "आपके कई संदेशों में उस तरह पैसे माँगे गए, जिससे हम सावधान करते हैं।",
  ],
  under_age: ["We were told that you are under 18.", "हमें बताया गया कि आपकी उम्र 18 साल से कम है।"],
  other: ["Our team made this decision.", "यह फ़ैसला हमारी टीम ने लिया।"],
};

/** A reason is a code, or the words staff wrote. */
const reasonOf = (lang: Language, reason: string) =>
  REASONS[reason] ? pick(lang)(...REASONS[reason]) : staffReason(lang, reason);

function AppealForm({ lang, path, label, done }: { lang: Language; path: string; label: string; done: () => void }) {
  const t = pick(lang);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (await run(() => api(path, { method: "POST", body: { reason } }))) done();
  };
  return (
    <form className={ui.stack} onSubmit={send}>
      <Field
        label={label}
        help={t(
          "You can appeal once against each decision. At least 10 letters.",
          "हर फ़ैसले पर एक बार अपील कर सकते हैं। कम से कम 10 अक्षर।",
        )}
        fault={error?.fields.reason}
      >
        {(field) => (
          <textarea
            {...field}
            required
            minLength={10}
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <Problem error={error} lang={lang} />
      <button type="submit" className={ui.button} disabled={busy}>
        {t("Send the appeal", "अपील भेजें")}
      </button>
    </form>
  );
}

/** What was appealed already, with the reviewer's answer. */
function Appeals({ lang, items }: { lang: Language; items: ComplaintReply[] }) {
  const t = pick(lang);
  if (!items.length) return null;
  return (
    <section className={ui.section}>
      <h2>{t("Your appeals", "आपकी अपीलें")}</h2>
      <ul className={ui.items}>
        {items.map((item) => (
          <li key={item.number}>
            <strong>
              {item.number}, {categoryName(lang, item.category)}
            </strong>
            <p>
              {item.appeal?.outcome
                ? statusName(lang, item.appeal.outcome)
                : t("A different reviewer will decide your appeal.", "आपकी अपील पर दूसरा जाँचकर्ता फ़ैसला करेगा।")}
            </p>
            {item.appeal && (
              <p className={ui.help}>
                {t("Sent", "भेजी गई")} {dayTime(item.appeal.createdAt, lang)}
              </p>
            )}
            {item.replies
              .filter((reply) => reply.fromStaff)
              .map((reply) => (
                <p key={reply.createdAt}>{reply.body}</p>
              ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

interface Removed {
  id: string;
  typedAddress: string;
}

export function AppealPanel({ lang }: { lang: Language }) {
  const t = pick(lang);
  const me = useLoad<Me>("/me");
  const held = Boolean(me.data?.restriction);
  const offers = useLoad<{ items: Removed[] }>(held ? "/me/offers?state=removed" : null);
  const [appeals, setAppeals] = useState<ComplaintReply[] | null>(null);
  const { busy, error, run } = useAction();

  const load = useCallback(
    () =>
      run(async () => {
        const { items } = await api<{ items: { number: number; category: string }[] }>("/me/complaints");
        const decisions = items.filter(({ category }) => category === "account" || category === "removal").slice(0, 10);
        setAppeals(await Promise.all(decisions.map(({ number }) => api<ComplaintReply>(`/complaints/${number}`))));
      }),
    [run],
  );
  const signedIn = Boolean(me.data);
  useEffect(() => {
    if (signedIn) load();
  }, [signedIn, load]);

  if (!me.data) return <Waiting error={me.error} lang={lang} retry={me.reload} />;
  const { status, restriction } = me.data;
  const banned = status === "suspended";
  const account = appeals?.filter((item) => item.category === "account") ?? [];
  const waiting = account.some((item) => !item.appeal?.outcome);
  // The end of a ban waits for an administrator after the reviewer agreed.
  const agreed = banned && account[0]?.appeal?.outcome === "changed";
  const open = offers.data?.items.filter(
    (offer) =>
      !appeals?.some(
        (item) => item.subjectId === offer.id && (!item.appeal?.outcome || item.appeal.outcome === "kept"),
      ),
  );
  const download = () => run(async () => save("my-data.json", JSON.stringify(await api("/me/data"), null, 2)));
  const leave = async () => {
    if (await run(() => api("/auth/sessions/current", { method: "DELETE" }).then(() => true)))
      location.assign(`/${lang}`);
  };

  return (
    <>
      {restriction ? (
        <div className={`${ui.note} ${ui.alarm} ${ui.section}`}>
          <p>
            <strong>
              {banned
                ? t("Your account is banned.", "आपका खाता रोक दिया गया है।")
                : t("Your account is restricted.", "आपके खाते पर रोक है।")}
            </strong>
          </p>
          <p>{reasonOf(lang, restriction.reason)}</p>
          {restriction.until && (
            <p>
              {t(
                `A person will review this by ${day(restriction.until, lang)}.`,
                `${day(restriction.until, lang)} तक हमारा कोई साथी इसे देखेगा।`,
              )}
            </p>
          )}
        </div>
      ) : (
        <p className={ui.section}>
          {t("There is no ban or restriction on your account.", "आपके खाते पर कोई रोक नहीं है।")}{" "}
          <a href={`/${lang}/account`}>{t("My account", "मेरा खाता")}</a>
        </p>
      )}
      <Problem error={error} lang={lang} />
      {agreed && (
        <p className={`${ui.note} ${ui.section}`}>
          {t(
            "The reviewer agreed with you. An administrator must still approve it.",
            "जाँचकर्ता आपसे सहमत है। अब प्रशासक की मंज़ूरी बाकी है।",
          )}
        </p>
      )}
      {restriction && appeals && !waiting && !agreed && (
        <section className={ui.section}>
          <AppealForm lang={lang} path="/me/appeal" label={t("Why is this wrong?", "यह गलत क्यों है?")} done={load} />
        </section>
      )}
      {appeals && open && open.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Removed offers", "हटाए गए प्रस्ताव")}</h2>
          {open.map((offer) => (
            <div key={offer.id} className={ui.stack}>
              <h3>{offer.typedAddress}</h3>
              <AppealForm
                lang={lang}
                path={`/offers/${offer.id}/appeal`}
                label={t("Why should this offer come back?", "यह प्रस्ताव वापस क्यों आए?")}
                done={load}
              />
            </div>
          ))}
        </section>
      )}
      <Appeals lang={lang} items={appeals ?? []} />
      <div className={`${ui.row} ${ui.section}`}>
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={download}>
          {t("Download my data", "मेरा डेटा डाउनलोड करें")}
        </button>
        <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={leave}>
          {t("Sign out", "साइन आउट")}
        </button>
      </div>
    </>
  );
}
