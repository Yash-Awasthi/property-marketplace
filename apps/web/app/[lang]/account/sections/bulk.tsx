"use client";

import { type ChangeEvent, useEffect, useState } from "react";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useConsent, useLoad } from "@/components/use";
import { api, upload } from "@/lib/api";
import { type FieldProblem, fieldText } from "@/lib/field-text";
import { day } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";

type State = "checked" | "running" | "done" | "failed" | "undone";
type RowState = "wrong" | "waiting" | "made" | "match" | "refused" | "undone";
interface Import {
  id: string;
  fileName: string;
  state: State;
  rowsTotal: number;
  rowsWrong: number;
  createdAt: string;
  stoppedCode: string | null;
  archiveReady: boolean;
  counts: Partial<Record<RowState, number>>;
}
interface Candidate {
  id: string;
  typedAddress: string;
  areaSqft: number;
  metres: number;
}
interface RowProblem extends FieldProblem {
  field: string;
  column?: { en: string; hi: string };
  en?: string;
  hi?: string;
  candidates?: Candidate[];
  hidden?: number;
}
interface Row {
  line: number;
  state: RowState;
  problems: RowProblem[];
  pictures: string[];
  offerId: string | null;
  address: string | null;
}
interface Day {
  perDay: number;
  left: number;
}

const stateName = (lang: Language, state: State) => {
  const t = pick(lang);
  return {
    checked: t("Checked, not started", "जाँची गई, शुरू नहीं"),
    running: t("Being brought in", "लाई जा रही है"),
    done: t("Finished", "पूरी"),
    failed: t("Stopped", "रुक गई"),
    undone: t("Taken back", "वापस ली गई"),
  }[state];
};
const rowName = (lang: Language, state: RowState) => {
  const t = pick(lang);
  return {
    wrong: t("Has problems", "इसमें गलतियाँ हैं"),
    waiting: t("Waiting", "बाकी"),
    made: t("Listing made", "प्रस्ताव बन गया"),
    match: t("Your answer is needed", "आपका जवाब चाहिए"),
    refused: t("Not accepted", "स्वीकार नहीं हुई"),
    undone: t("Taken back", "वापस ली गई"),
  }[state];
};
const rowTone = (state: RowState) =>
  state === "made" ? "good" : state === "wrong" || state === "refused" ? "bad" : state === "match" ? "wait" : undefined;

const whyStopped = (lang: Language, code: string) => {
  const t = pick(lang);
  const texts: Record<string, string> = {
    DAY_FULL: t("The number for today is reached. It goes on tomorrow.", "आज की संख्या पूरी हो गई। यह कल आगे बढ़ेगी।"),
    TOO_MANY: t(
      "Today's limit for uploads is reached. It goes on tomorrow.",
      "आज की अपलोड सीमा पूरी हो गई। यह कल आगे बढ़ेगी।",
    ),
    ACCOUNT_FULL: t(
      "Your space for files is full. Remove some files, and it goes on.",
      "फ़ाइलों की आपकी जगह भर गई है। कुछ फ़ाइलें हटाएँ, तब यह आगे बढ़ेगी।",
    ),
    TRY_LATER: t("A service does not answer. It tries again.", "एक सेवा जवाब नहीं दे रही। यह फिर कोशिश करेगी।"),
    RESTRICTED: t("Your account may not add listings now.", "आपका खाता अभी प्रस्ताव नहीं डाल सकता।"),
    OFFICE_RIGHT: t(
      "You no longer have the right for the office's listings.",
      "दफ़्तर के प्रस्तावों का अधिकार अब आपके पास नहीं है।",
    ),
  };
  return texts[code] ?? code;
};

const dayText = (lang: Language, { perDay, left }: Day) =>
  pick(lang)(
    `Today you can bring in ${left} more of ${perDay} listings. The number grows once your listings pass their checks.`,
    `आज आप ${perDay} में से ${left} और प्रस्ताव ला सकते हैं। आपके प्रस्ताव जाँच में पास होने पर यह संख्या बढ़ती है।`,
  );

/** What the server says about a whole file or archive. */
const reason = (lang: Language, extra: Record<string, unknown> | undefined) =>
  (extra?.reason as { en: string; hi: string } | undefined)?.[lang];

export function Bulk({ lang }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Import[]; day: Day; mostRows: number }>("/imports");
  const action = useAction();
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const check = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    action.run(async () => {
      const made = await api<{ id: string }>("/imports", {
        method: "POST",
        body: { fileName: file.name.slice(-200), file: await file.text() },
      });
      location.assign(`/${lang}/account/import/${made.id}`);
    });
    input.value = "";
  };
  return (
    <>
      <h1>{t("Many listings at once", "एक साथ कई प्रस्ताव")}</h1>
      <p className={ui.lead}>
        {t(
          `Fill one row for each listing, up to ${data.mostRows} rows. Each one passes the same checks as a listing you type in, and is saved as a draft.`,
          `हर प्रस्ताव के लिए एक पंक्ति भरें, अधिकतम ${data.mostRows} पंक्तियाँ। हर एक की वही जाँच होती है जो हाथ से भरे प्रस्ताव की, और वह ड्राफ़्ट में सहेजा जाता है।`,
        )}
      </p>
      <p>{dayText(lang, data.day)}</p>
      <section className={ui.section}>
        <h2>{t("1. Get the template", "1. नमूना फ़ाइल लें")}</h2>
        <div className={ui.row}>
          <a className={`${ui.button} ${ui.quiet}`} href="/v1/imports/template?lang=en" download>
            {t("English headings", "अंग्रेज़ी शीर्षक")}
          </a>
          <a className={`${ui.button} ${ui.quiet}`} href="/v1/imports/template?lang=hi" download>
            {t("Hindi headings", "हिंदी शीर्षक")}
          </a>
        </div>
      </section>
      <section className={ui.section}>
        <h2>{t("2. Check your file", "2. अपनी फ़ाइल जाँचें")}</h2>
        <Problem error={action.error} lang={lang} />
        <Field
          label={t("CSV file", "CSV फ़ाइल")}
          help={t(
            "Save it as CSV in UTF-8. Nothing is listed yet.",
            "इसे UTF-8 CSV के रूप में सहेजें। अभी कुछ भी सूची में नहीं आता।",
          )}
          fault={reason(lang, action.error?.extra)}
        >
          {(field) => (
            <input
              {...field}
              className={ui.input}
              type="file"
              accept=".csv,text/csv"
              disabled={action.busy}
              onChange={check}
            />
          )}
        </Field>
      </section>
      {data.items.length > 0 && (
        <section className={ui.section}>
          <h2>{t("Your files", "आपकी फ़ाइलें")}</h2>
          <ul className={ui.items}>
            {data.items.map((item) => (
              <li key={item.id}>
                <a href={`/${lang}/account/import/${item.id}`}>{item.fileName}</a>{" "}
                <Badge>{stateName(lang, item.state)}</Badge>
                <p className={ui.help}>
                  {day(item.createdAt, lang)}. {t(`${item.rowsTotal} rows`, `${item.rowsTotal} पंक्तियाँ`)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function OneImport({ lang, id }: SectionProps) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<Import & { rows: Row[]; day: Day }>(`/imports/${id}`);
  const action = useAction();
  const consent = useConsent();
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [send, setSend] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const running = data?.state === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [running, reload]);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;

  const post = (path: string, body?: unknown) =>
    action.run(async () => {
      await api(`/imports/${id}${path}`, { method: "POST", body });
      reload();
    });
  const archive = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    action.run(async () => {
      try {
        await api(`/imports/${id}/archive`, { method: "POST", body: { bytes: file.size } });
        await upload("import", id, file, setSent);
      } finally {
        setSent(null);
        reload();
      }
    });
    input.value = "";
  };
  const counts = data.counts;
  const left = (counts.waiting ?? 0) + (counts.match ?? 0);
  const finished = (counts.made ?? 0) + (counts.refused ?? 0) + left;
  const withPictures = data.rows.some((row) => row.pictures.length);
  const rows = onlyProblems ? data.rows.filter((row) => row.problems.length) : data.rows;
  return (
    <>
      <p>
        <a href={`/${lang}/account/import`}>{t("All files", "सभी फ़ाइलें")}</a>
      </p>
      <h1>{data.fileName}</h1>
      <p role="status">
        <Badge>{stateName(lang, data.state)}</Badge>{" "}
        {t(
          `${data.rowsTotal} rows, ${data.rowsWrong} with problems, ${counts.made ?? 0} listings made`,
          `${data.rowsTotal} पंक्तियाँ, ${data.rowsWrong} में गलतियाँ, ${counts.made ?? 0} प्रस्ताव बने`,
        )}
      </p>
      {running && finished > 0 && (
        <progress value={finished - (counts.waiting ?? 0)} max={finished} aria-label={t("Progress", "प्रगति")} />
      )}
      {data.stoppedCode && <p className={ui.note}>{whyStopped(lang, data.stoppedCode)}</p>}
      <Problem error={action.error} lang={lang} />

      {data.state === "checked" && (
        <section className={ui.section}>
          {withPictures && (
            <Field
              label={t("Pictures in one ZIP archive", "एक ZIP फ़ाइल में तस्वीरें")}
              help={
                data.archiveReady
                  ? t("The pictures have arrived.", "तस्वीरें मिल गई हैं।")
                  : t("File names must be those in your rows.", "फ़ाइलों के नाम वही हों जो पंक्तियों में लिखे हैं।")
              }
              fault={reason(lang, action.error?.extra) ?? action.error?.fields.archive}
            >
              {(field) => (
                <input
                  {...field}
                  className={ui.input}
                  type="file"
                  accept=".zip"
                  disabled={action.busy}
                  onChange={archive}
                />
              )}
            </Field>
          )}
          {sent !== null && <progress value={sent} max={1} aria-label={t("Sending", "भेजी जा रही है")} />}
          <p>{dayText(lang, data.day)}</p>
          {consent.data ? (
            <label className={ui.tick}>
              <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
              <span>{consent.data.publicPlace[lang]}</span>
            </label>
          ) : (
            <Waiting error={consent.error} lang={lang} retry={consent.reload} />
          )}
          <label className={ui.tick}>
            <input type="checkbox" checked={send} onChange={(event) => setSend(event.target.checked)} />
            <span>
              {t(
                "Send complete rows for checking at once. The others stay drafts.",
                "पूरी पंक्तियाँ तुरंत जाँच के लिए भेजें। बाकी ड्राफ़्ट रहेंगी।",
              )}
            </span>
          </label>
          <div>
            <button
              type="button"
              className={ui.button}
              disabled={action.busy || !agreed || !counts.waiting}
              onClick={() => post("/start", { publicPlace: consent.data?.publicPlace.version, send })}
            >
              {t(`Start with ${counts.waiting ?? 0} rows`, `${counts.waiting ?? 0} पंक्तियों से शुरू करें`)}
            </button>
          </div>
        </section>
      )}

      <section className={ui.section}>
        <h2>{t("Rows", "पंक्तियाँ")}</h2>
        <label className={ui.tick}>
          <input type="checkbox" checked={onlyProblems} onChange={(event) => setOnlyProblems(event.target.checked)} />
          <span>{t("Only rows with problems", "केवल गलती वाली पंक्तियाँ")}</span>
        </label>
        <ul className={ui.items}>
          {rows.map((row) => (
            <li key={row.line}>
              <strong>{t(`Row ${row.line}`, `पंक्ति ${row.line}`)}</strong>{" "}
              <Badge tone={rowTone(row.state)}>{rowName(lang, row.state)}</Badge>
              {row.address && <p>{row.address}</p>}
              {row.state === "match" ? (
                <Match
                  lang={lang}
                  row={row}
                  busy={action.busy}
                  answer={(body) => post(`/rows/${row.line}/match`, body)}
                />
              ) : (
                row.problems.map((problem) => (
                  <p key={`${problem.field}:${problem.code}`} className={ui.fault}>
                    {problem.column && `${problem.column[lang]}: `}
                    {problem[lang] ?? fieldText(lang, problem)}
                  </p>
                ))
              )}
              {row.offerId && (
                <a href={`/${lang}/account/offers/${row.offerId}`}>{t("Open the listing", "प्रस्ताव खोलें")}</a>
              )}
            </li>
          ))}
        </ul>
      </section>

      {data.state !== "undone" && (
        <section className={ui.section}>
          <h2>{t("Take this file back", "यह फ़ाइल वापस लें")}</h2>
          <p>
            {t(
              "Its drafts are deleted. Listings that are public or being checked are closed as withdrawn. Messages stay.",
              "इसके ड्राफ़्ट हटा दिए जाते हैं। सार्वजनिक या जाँच में चल रहे प्रस्ताव वापस लिए हुए मानकर बंद होते हैं। संदेश बने रहते हैं।",
            )}
          </p>
          <label className={ui.tick}>
            <input type="checkbox" checked={sure} onChange={(event) => setSure(event.target.checked)} />
            <span>{t("Yes, take it back", "हाँ, वापस लें")}</span>
          </label>
          <div>
            <button
              type="button"
              className={`${ui.button} ${ui.danger}`}
              disabled={action.busy || !sure}
              onClick={() => post("/undo")}
            >
              {t("Take back", "वापस लें")}
            </button>
          </div>
        </section>
      )}
    </>
  );
}

function Match({
  lang,
  row,
  busy,
  answer,
}: {
  lang: Language;
  row: Row;
  busy: boolean;
  answer: (body: object) => void;
}) {
  const t = pick(lang);
  const { candidates = [], hidden = 0 } = row.problems[0] ?? {};
  return (
    <>
      <p>{t("This may already be listed. Is it the same place?", "यह शायद पहले से सूची में है। क्या यह वही जगह है?")}</p>
      {candidates.map((candidate) => (
        <div key={candidate.id} className={`${ui.row} ${ui.between}`}>
          <span>
            {candidate.typedAddress}, {candidate.areaSqft.toLocaleString("en-IN")} {t("sq ft", "वर्ग फ़ुट")},{" "}
            {t(`${candidate.metres} m away`, `${candidate.metres} मीटर दूर`)}
          </span>
          <button
            type="button"
            className={`${ui.button} ${ui.quiet}`}
            disabled={busy}
            onClick={() => answer({ answer: "same", propertyId: candidate.id })}
          >
            {t("The same place", "वही जगह")}
          </button>
        </div>
      ))}
      {hidden > 0 && (
        <p className={ui.help}>
          {t(
            `${hidden} more likely matches are not public yet and cannot be shown.`,
            `${hidden} और संभावित मेल अभी सार्वजनिक नहीं हैं, इसलिए दिखाए नहीं जा सकते।`,
          )}
        </p>
      )}
      <div>
        <button type="button" className={ui.button} disabled={busy} onClick={() => answer({ answer: "different" })}>
          {t("It is another place", "यह दूसरी जगह है")}
        </button>
      </div>
    </>
  );
}
