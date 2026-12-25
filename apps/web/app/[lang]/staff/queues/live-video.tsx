"use client";

import { useState } from "react";
import { Field, Waiting } from "@/components/forms";
import ui from "@/components/ui.module.css";
import { useLoad } from "@/components/use";
import { day, dayTime } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import { CallButtons } from "../../account/sections/call";
import { Decide } from "../decide";
import type { Row } from "./complaints";
import { passFailChoices } from "./papers";

/** How long a pass of a land check holds. */
export function PassEnds({ lang }: { lang: Language }) {
  const t = pick(lang);
  const end = new Date();
  end.setFullYear(end.getFullYear() + 1);
  return (
    <p className={ui.help}>
      {t(`A pass today holds until ${day(end, lang)}.`, `आज सही मानी गई जाँच ${day(end, lang)} तक रहेगी।`)}
    </p>
  );
}

/** Accept one of the offered times, or clear the appointment. */
export function Appointment({ lang, path, row, done }: { lang: Language; path: string; row: Row; done: () => void }) {
  const t = pick(lang);
  const offered: string[] = row.proposedTimes?.length ? row.proposedTimes : row.scheduledAt ? [row.scheduledAt] : [];
  return (
    <>
      {!row.acceptedAt && (
        <Decide
          lang={lang}
          path={`${path}/accept`}
          done={done}
          reasonKey={null}
          choices={offered
            .filter((at) => new Date(at).getTime() > Date.now())
            .map((at) => ({
              label: `${t("Accept", "स्वीकार करें")}: ${dayTime(at, lang)}`,
              body: { at },
            }))}
        />
      )}
      <details>
        <summary>{t("Cancel the appointment", "मुलाक़ात रद्द करें")}</summary>
        <Decide
          lang={lang}
          path={`${path}/cancel`}
          done={done}
          reasonLabel={t("Why it is cancelled (the seller reads this)", "क्यों रद्द हुई (विक्रेता इसे पढ़ेगा)")}
          choices={[{ label: t("Cancel it", "रद्द करें"), body: {}, danger: true }]}
        />
      </details>
    </>
  );
}

export function LiveVideoRow({ lang, row, myId, done }: { lang: Language; row: Row; myId: string; done: () => void }) {
  const t = pick(lang);
  const path = `/staff/live-video/${row.id}`;
  const { data, error, reload } = useLoad<{ staffId: string | null; acceptedAt: string | null }>(path);
  return (
    <>
      <h2>
        {row.seller}, {row.scheduledAt && dayTime(row.scheduledAt, lang)}
      </h2>
      <p>{row.typedAddress}</p>
      <Appointment
        lang={lang}
        path={path}
        row={row}
        done={() => {
          reload();
          done();
        }}
      />
      {!data && <Waiting error={error} lang={lang} retry={reload} />}
      {row.acceptedAt && data && (
        <>
          {data.staffId === myId ? (
            <>
              <p className={ui.help}>
                {t(
                  "Call from 15 minutes before to one hour after the time.",
                  "तय समय से 15 मिनट पहले से एक घंटा बाद तक कॉल करें।",
                )}
              </p>
              <CallButtons
                lang={lang}
                path={`${path}/call`}
                name={row.seller}
                liveVideoCheckId={row.id}
                media={["browser_video"]}
              />
            </>
          ) : (
            <p>
              {t(
                "The reviewer who accepted the time makes the call and may pass it.",
                "समय स्वीकार करने वाला जाँचकर्ता ही कॉल करेगा और सही मान सकता है।",
              )}
            </p>
          )}
          <Completion lang={lang} path={path} mayPass={data.staffId === myId} done={done} />
        </>
      )}
    </>
  );
}

function Completion({
  lang,
  path,
  mayPass,
  done,
}: {
  lang: Language;
  path: string;
  mayPass: boolean;
  done: () => void;
}) {
  const t = pick(lang);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState({ latitude: "", longitude: "", corners: "", papers: "" });
  const points: [string, string][] = [
    [
      "sellerFaceMatchesIdentity",
      t("The seller’s face matches the identity card", "विक्रेता का चेहरा पहचान पत्र से मिलता है"),
    ],
    ["placeMatchesPin", t("The place matches the pin", "जगह निशान से मेल खाती है")],
    ["boundaryShown", t("The whole boundary was shown", "पूरी सीमा दिखाई गई")],
    ["nobodyElseInPossession", t("Nobody else uses the land", "ज़मीन कोई और इस्तेमाल नहीं कर रहा")],
  ];
  const checklist = Object.fromEntries(points.map(([key]) => [key, Boolean(ticked[key])]));
  const papers = form.papers
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const record = {
    checklist,
    ...(form.latitude &&
      form.longitude && { position: { latitude: Number(form.latitude), longitude: Number(form.longitude) } }),
    ...(form.corners && { cornersSeen: Number(form.corners) }),
    ...(papers.length && { papersShown: papers }),
  };
  const number = (key: "latitude" | "longitude" | "corners", label: string) => (
    <Field label={label}>
      {(field) => (
        <input
          {...field}
          className={ui.input}
          type="number"
          step="any"
          value={form[key]}
          onChange={(event) => setForm({ ...form, [key]: event.target.value })}
        />
      )}
    </Field>
  );
  return (
    <>
      {points.map(([key, label]) => (
        <label key={key} className={ui.tick}>
          <input
            type="checkbox"
            checked={Boolean(ticked[key])}
            onChange={(event) => setTicked({ ...ticked, [key]: event.target.checked })}
          />
          <span>{label}</span>
        </label>
      ))}
      <div className={ui.two}>
        {number("latitude", t("Seller’s latitude during the call", "कॉल के समय विक्रेता का अक्षांश"))}
        {number("longitude", t("Seller’s longitude during the call", "कॉल के समय विक्रेता का देशांतर"))}
        {number("corners", t("Corners of the land seen (3 or more)", "ज़मीन के कितने कोने दिखे (3 या ज़्यादा)"))}
      </div>
      <Field label={t("Papers shown, one on each line", "दिखाए गए कागज़, हर पंक्ति में एक")}>
        {(field) => (
          <textarea
            {...field}
            value={form.papers}
            onChange={(event) => setForm({ ...form, papers: event.target.value })}
          />
        )}
      </Field>
      <PassEnds lang={lang} />
      <Decide
        lang={lang}
        path={`${path}/complete`}
        done={done}
        choices={passFailChoices(t).map((choice) => ({
          ...choice,
          disabled: choice.body.result === "passed" && !mayPass,
          body: { ...choice.body, ...record },
        }))}
      />
    </>
  );
}
