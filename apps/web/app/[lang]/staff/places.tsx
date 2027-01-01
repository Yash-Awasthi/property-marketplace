"use client";

import { type FormEvent, useState } from "react";
import { FilePick } from "@/components/file-pick";
import { Badge, Field, Problem, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api } from "@/lib/api";
import { dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { type Pick, pick } from "@/lib/text";
import { Areas } from "./areas";
import { Decide } from "./decide";

interface Import {
  id: number;
  kind: "locality" | "landmark";
  fileName: string;
  requestedBy: string;
  createdAt: string;
  appliedAt: string | null;
  refusedAt: string | null;
  undoneAt: string | null;
  counts: { added: number; changed: number; same: number };
}

type Values = Record<string, unknown>;
interface Differences {
  counts: Import["counts"];
  added: { code?: string; nameEn: string }[];
  changed: { id: string; before: Values; after: Values }[];
  similar: { line: number; code: string; nameEn: string; existing: string }[];
  codes: number;
  clashes: { key: string; propertyId: string; otherId: string }[];
}

interface Wrong {
  line: number;
  column: string;
  message: string;
}

/** The columns the server reads, as in its own list. */
const COLUMNS = {
  locality:
    "code, old_code, kind, state, district, tehsil, name_en, name_hi, aliases, latitude, longitude, radius_km, pin_codes, parent",
  landmark: "kind, name_en, name_hi, latitude, longitude, source, licence, seen_on",
};

const fieldNames = (t: Pick): Record<string, string> => ({
  code: t("Code", "कोड"),
  kind: t("Kind", "प्रकार"),
  state: t("State", "राज्य"),
  district: t("District", "ज़िला"),
  tehsil: t("Tehsil", "तहसील"),
  nameEn: t("English name", "अंग्रेज़ी नाम"),
  nameHi: t("Hindi name", "हिंदी नाम"),
  aliases: t("Other names", "दूसरे नाम"),
  latitude: t("Latitude", "अक्षांश"),
  longitude: t("Longitude", "देशांतर"),
  radiusKm: t("Radius (km)", "घेरा (किमी)"),
  pinCodes: t("PIN codes", "पिन कोड"),
  parent: t("Lies inside", "किसके अंदर"),
  source: t("Source", "स्रोत"),
});

const written = (value: unknown) =>
  Array.isArray(value) ? value.join(", ") : String((value as string | number | null | undefined) ?? "");

export function PlaceImports({ lang, myId }: { lang: Language; myId: string }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Import[] }>("/staff/place-imports");
  const [kind, setKind] = useState<Import["kind"]>("locality");
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [round, setRound] = useState(0);
  const { busy, error: fault, run } = useAction();
  const wrong = fault?.extra.lines as Wrong[] | undefined;
  const check = (event: FormEvent) => {
    event.preventDefault();
    return run(async () => {
      const body = { kind, fileName: file!.name, file: await file!.text(), reason: reason.trim() };
      const made = await api<{ id: number }>("/staff/place-imports", { method: "POST", body });
      setOpen(made.id);
      setReason("");
      reload();
    });
  };
  const done = () => {
    setRound((value) => value + 1);
    reload();
  };
  const kinds = { locality: t("Localities", "इलाके"), landmark: t("Landmarks", "पहचान की जगहें") };
  return (
    <>
      <form className={ui.stack} onSubmit={check}>
        <Field label={t("What the file holds", "फ़ाइल में क्या है")}>
          {(props) => (
            <select {...props} value={kind} onChange={(event) => setKind(event.target.value as Import["kind"])}>
              <option value="locality">{kinds.locality}</option>
              <option value="landmark">{kinds.landmark}</option>
            </select>
          )}
        </Field>
        <Field
          label={t("CSV file", "CSV फ़ाइल")}
          help={
            <>
              {t("First line names the columns:", "पहली पंक्ति में कॉलम के नाम:")} <code lang="en">{COLUMNS[kind]}</code>
            </>
          }
        >
          {(props) => (
            <FilePick
              lang={lang}
              {...props}
              accept=".csv,text/csv"
              required
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          )}
        </Field>
        <Field label={t("Reason for the import", "आयात का कारण")}>
          {(props) => (
            <input
              {...props}
              className={ui.input}
              required
              minLength={5}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
        <Problem error={fault} lang={lang} />
        {wrong && (
          <ul>
            {wrong.map((problem) => (
              <li key={`${problem.line}${problem.column}${problem.message}`}>
                {t("Line", "पंक्ति")} {problem.line}, {problem.column}: {problem.message}
              </li>
            ))}
          </ul>
        )}
        <button type="submit" className={ui.button} disabled={busy || !file}>
          {t("Check the file", "फ़ाइल जाँचें")}
        </button>
        <p className={ui.help}>
          {t("Nothing is added until another administrator approves.", "दूसरे प्रशासक की मंज़ूरी से पहले कुछ नहीं जुड़ता।")}
        </p>
      </form>
      {!data ? (
        <Waiting error={error} lang={lang} retry={reload} />
      ) : (
        <ul className={ui.items}>
          {data.items.map((item) => {
            const waiting = !item.appliedAt && !item.refusedAt;
            const own = item.requestedBy === myId;
            return (
              <li key={item.id}>
                <div className={`${ui.row} ${ui.between}`}>
                  <strong>
                    {item.fileName}, {kinds[item.kind]}
                  </strong>
                  <Badge tone={waiting ? "wait" : item.appliedAt && !item.undoneAt ? "good" : undefined}>
                    {item.undoneAt
                      ? t("Taken back", "वापस लिया")
                      : item.appliedAt
                        ? t("Added", "जोड़ा गया")
                        : item.refusedAt
                          ? t("Refused", "मना किया")
                          : t("Waiting for approval", "मंज़ूरी का इंतज़ार")}
                  </Badge>
                </div>
                <p>
                  {dayTime(item.createdAt, lang)}.{" "}
                  {t(
                    `${item.counts.added} new, ${item.counts.changed} changed, ${item.counts.same} the same`,
                    `${item.counts.added} नई, ${item.counts.changed} बदली, ${item.counts.same} पहले जैसी`,
                  )}
                </p>
                <button
                  type="button"
                  className={`${ui.button} ${ui.quiet}`}
                  aria-expanded={open === item.id}
                  onClick={() => setOpen(open === item.id ? null : item.id)}
                >
                  {t("List of differences", "अंतर की सूची")}
                </button>
                {open === item.id && <Details key={round} lang={lang} id={item.id} />}
                {waiting && (
                  <>
                    {own && (
                      <p>
                        {t(
                          "You sent this file, so another administrator must approve it.",
                          "यह फ़ाइल आपने भेजी है, इसलिए कोई और प्रशासक मंज़ूरी देगा।",
                        )}
                      </p>
                    )}
                    <Decide
                      lang={lang}
                      path={`/staff/place-imports/${item.id}`}
                      done={done}
                      choices={[
                        ...(own ? [] : [{ label: t("Approve", "मंज़ूर करें"), body: { decision: "approved" } }]),
                        {
                          label: own ? t("Take it back", "वापस लें") : t("Refuse", "मना करें"),
                          body: { decision: "refused" },
                          danger: true,
                        },
                      ]}
                    />
                  </>
                )}
                {item.appliedAt && !item.undoneAt && (
                  <details>
                    <summary>{t("Take these places back", "ये जगहें वापस लें")}</summary>
                    <p>
                      {t(
                        "Not possible once a property uses them or a later file changed them.",
                        "अगर कोई संपत्ति इन्हें इस्तेमाल करती है या बाद की फ़ाइल ने इन्हें बदला है, तो यह नहीं हो सकता।",
                      )}
                    </p>
                    <Decide
                      lang={lang}
                      path={`/staff/place-imports/${item.id}/undo`}
                      done={done}
                      choices={[{ label: t("Take back", "वापस लें"), body: {}, danger: true }]}
                    />
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Areas lang={lang} />
    </>
  );
}

function Details({ lang, id }: { lang: Language; id: number }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ differences: Differences }>(`/staff/place-imports/${id}`);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const { added, changed, similar, codes, clashes } = data.differences;
  const names = fieldNames(t);
  return (
    <div className={ui.stack}>
      {added.length > 0 && (
        <>
          <h3>{t("New places", "नई जगहें")}</h3>
          <ul>
            {added.map((place, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two landmarks may share a name, and the list never changes
              <li key={`${place.code ?? place.nameEn}${index}`}>
                {place.nameEn} {place.code}
              </li>
            ))}
          </ul>
        </>
      )}
      {changed.length > 0 && (
        <>
          <h3>{t("Changed places", "बदली हुई जगहें")}</h3>
          <ul>
            {changed.map(({ id: at, before, after }) => (
              <li key={at}>
                <strong>{written(after.nameEn)}</strong>
                <ul>
                  {Object.keys(names)
                    .filter((key) => written(before[key]) !== written(after[key]))
                    .map((key) => (
                      <li key={key}>
                        {names[key]}: {written(before[key])} → {written(after[key])}
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      {similar.length > 0 && (
        <>
          <h3>{t("Sounds like a place already there", "पहले से मौजूद जगह जैसा नाम")}</h3>
          <ul>
            {similar.map((place) => (
              <li key={place.line}>
                {t("Line", "पंक्ति")} {place.line}: {place.nameEn} ({place.code}), {t("like", "जैसा")} {place.existing}
              </li>
            ))}
          </ul>
        </>
      )}
      {codes > 0 && <p>{t(`${codes} codes are replaced.`, `${codes} कोड बदले जाएँगे।`)}</p>}
      {clashes.length > 0 && (
        <>
          <h3>{t("Properties that may be the same, to look at", "जो संपत्तियाँ एक हो सकती हैं, देखें")}</h3>
          <ul>
            {clashes.map((clash) => (
              <li key={clash.key}>
                <a href={`/${lang}/staff/property/${clash.propertyId}`}>{clash.key}</a>{" "}
                <a href={`/${lang}/staff/property/${clash.otherId}`}>{t("and the other one", "और दूसरी")}</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
