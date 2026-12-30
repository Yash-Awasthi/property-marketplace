"use client";

import { useContext, useState } from "react";
import { FilePick } from "@/components/file-pick";
import { Field, Problem, Waiting } from "@/components/forms";
import { Nothing } from "@/components/nothing";
import ui from "@/components/ui.module.css";
import { useAction, useLoad } from "@/components/use";
import { api, upload } from "@/lib/api";
import { dayTime } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Around, Decide } from "../decide";
import { Facts, type Row } from "./complaints";
import { Appointment, PassEnds } from "./live-video";
import { PlaceMap } from "./offers";
import { passFailChoices } from "./papers";

/** Taken on the spot by staff, before the visit is finished. */
function VisitPhotos({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [sent, setSent] = useState(0);
  const { busy, error, run } = useAction();
  return (
    <>
      <Field label={t("Photos you took there (at least 2)", "वहाँ आपकी ली हुई फ़ोटो (कम से कम 2)")}>
        {(field) => (
          <FilePick
            lang={lang}
            {...field}
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            multiple
            disabled={busy}
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              void run(async () => {
                for (const file of files) {
                  const made = await api<{ id: string }>(`/staff/site-visits/${id}/photos`, {
                    method: "POST",
                    body: { bytes: file.size },
                  });
                  await upload("media", made.id, file, () => {});
                  setSent((count) => count + 1);
                }
              });
            }}
          />
        )}
      </Field>
      <p role="status">{sent > 0 && t(`${sent} photos sent`, `${sent} फ़ोटो भेजी गईं`)}</p>
      <Problem error={error} lang={lang} />
    </>
  );
}

/** Read from the phone, or typed by hand, which a second reviewer then confirms. */
function Result({ lang, id, done }: { lang: Language; id: string; done: () => void }) {
  const t = pick(lang);
  const { say } = useContext(Around);
  const [at, setAt] = useState({ latitude: "", longitude: "" });
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const position = {
    latitude: Number(at.latitude),
    longitude: Number(at.longitude),
    ...(accuracy === null ? { typed: true } : { accuracyM: accuracy }),
  };
  const typed = (key: keyof typeof at, label: string) => (
    <Field label={label}>
      {(field) => (
        <input
          {...field}
          className={ui.input}
          type="number"
          step="any"
          value={at[key]}
          onChange={(event) => {
            setAccuracy(null);
            setAt({ ...at, [key]: event.target.value });
          }}
        />
      )}
    </Field>
  );
  return (
    <>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        onClick={() => {
          setFailed(false);
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
              setAt({ latitude: String(coords.latitude), longitude: String(coords.longitude) });
              setAccuracy(Math.round(coords.accuracy));
            },
            () => setFailed(true),
            { enableHighAccuracy: true, timeout: 20_000 },
          );
        }}
      >
        {t("I am here: use my position", "मैं यहीं हूँ: मेरी जगह लें")}
      </button>
      <p role="status">
        {failed && t("The phone did not give a position.", "फ़ोन से जगह नहीं मिली।")}
        {accuracy !== null && t(`Position read, accurate to ${accuracy} m.`, `जगह मिल गई, ${accuracy} मीटर तक सही।`)}
      </p>
      <div className={ui.two}>
        {typed("latitude", t("Latitude", "अक्षांश"))}
        {typed("longitude", t("Longitude", "देशांतर"))}
      </div>
      {accuracy === null && at.latitude && (
        <p className={ui.help}>
          {t(
            "A position typed by hand is confirmed by a second reviewer.",
            "हाथ से लिखी जगह की पुष्टि दूसरा जाँचकर्ता करेगा।",
          )}
        </p>
      )}
      <VisitPhotos lang={lang} id={id} />
      <PassEnds lang={lang} />
      <Decide
        lang={lang}
        path={`/staff/site-visits/${id}/complete`}
        reasonLabel={t("What you saw", "आपने क्या देखा")}
        done={async (answer) => {
          if (answer?.secondPerson) {
            say(
              t("Saved. A second reviewer must now confirm the place.", "सहेजा गया। अब दूसरा जाँचकर्ता जगह की पुष्टि करेगा।"),
            );
            // The second person must be able to take the case.
            await api(`/staff/queues/site-visits/${id}/claim`, { method: "DELETE" }).catch(() => {});
          }
          done();
        }}
        choices={passFailChoices(t).map((choice) => ({
          ...choice,
          disabled: !at.latitude || !at.longitude,
          body: { ...choice.body, position },
        }))}
      />
    </>
  );
}

function Confirm({ lang, id, done }: { lang: Language; id: string; done: () => void }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{
    waiting: { result: string; reason: string; position: { latitude: number; longitude: number } } | null;
  }>(`/staff/site-visits/${id}/waiting`);
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  if (!data.waiting) return null;
  const { reason, position } = data.waiting;
  return (
    <>
      <Facts
        rows={[
          [t("What they saw", "उन्होंने क्या देखा"), reason],
          [t("Place typed by hand", "हाथ से लिखी जगह"), `${position.latitude}, ${position.longitude}`],
        ]}
      />
      <Decide
        lang={lang}
        path={`/staff/site-visits/${id}/confirm`}
        done={done}
        choices={[
          { label: t("The place is right", "जगह सही है"), body: { decision: "approved" } },
          { label: t("The place is not right", "जगह सही नहीं"), body: { decision: "refused" }, danger: true },
        ]}
      />
    </>
  );
}

export function VisitRow({ lang, row, myId, done }: { lang: Language; row: Row; myId: string; done: () => void }) {
  const t = pick(lang);
  const [map, setMap] = useState(false);
  const at = `${row.latitude.toFixed(5)},${row.longitude.toFixed(5)}`;
  return (
    <>
      <h2>{row.typedAddress}</h2>
      <p>{row.scheduledAt ? dayTime(row.scheduledAt, lang) : t("No time yet", "अभी समय तय नहीं")}</p>
      <p>{at}</p>
      <p className={ui.row}>
        <a
          className={ui.button}
          href={`https://www.google.com/maps/dir/?api=1&destination=${at}`}
          target="_blank"
          rel="noreferrer"
        >
          {t("Way there", "वहाँ का रास्ता")}
        </a>
        {!map && (
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setMap(true)}>
            {t("Show the map", "नक्शा दिखाएँ")}
          </button>
        )}
      </p>
      {map && (
        <PlaceMap
          lang={lang}
          label={row.typedAddress}
          center={[row.longitude, row.latitude]}
          zoom={16}
          points={[{ id: null, at: [row.longitude, row.latitude], label: t("Pin", "निशान") }]}
        />
      )}
      {row.waitsForSecond ? (
        row.waitsForSecond === myId ? (
          <p>{t("A second reviewer must confirm the place.", "दूसरा जाँचकर्ता जगह की पुष्टि करेगा।")}</p>
        ) : (
          <Confirm lang={lang} id={row.id} done={done} />
        )
      ) : (
        <>
          <Appointment lang={lang} path={`/staff/site-visits/${row.id}`} row={row} done={done} />
          {row.acceptedAt && <Result lang={lang} id={row.id} done={done} />}
        </>
      )}
    </>
  );
}

interface Disputed {
  id: string;
  startsAt: string;
  buyerSaid: "yes" | "no" | null;
  sellerSaid: "yes" | "no" | null;
  buyer: { name: string };
  seller: { name: string };
}

/** Visits between buyer and seller where the two say different things. */
export function DisputedVisits({ lang }: { lang: Language }) {
  const t = pick(lang);
  const { data, error, reload } = useLoad<{ items: Disputed[] }>("/staff/visits");
  if (!data) return <Waiting error={error} lang={lang} retry={reload} />;
  const said = (answer: "yes" | "no" | null) =>
    answer === "yes"
      ? t("Says it took place", "कहते हैं कि विज़िट हुई")
      : answer === "no"
        ? t("Says it did not", "कहते हैं कि नहीं हुई")
        : t("No answer", "कोई जवाब नहीं");
  return (
    <>
      {data.items.length === 0 && (
        <Nothing>
          <p>{t("Nothing is waiting here.", "यहाँ कुछ बाकी नहीं है।")}</p>
        </Nothing>
      )}
      <ul className={ui.items}>
        {data.items.map((visit) => (
          <li key={visit.id}>
            <h2>{dayTime(visit.startsAt, lang)}</h2>
            <Facts
              rows={[
                [`${t("Buyer", "खरीदार")}: ${visit.buyer.name}`, said(visit.buyerSaid)],
                [`${t("Seller", "विक्रेता")}: ${visit.seller.name}`, said(visit.sellerSaid)],
              ]}
            />
            <Decide
              lang={lang}
              path={`/staff/visits/${visit.id}/decision`}
              done={reload}
              choices={[
                { label: t("It took place", "विज़िट हुई"), body: { result: "completed" } },
                { label: t("It was missed", "विज़िट छूट गई"), body: { result: "no_show" } },
              ]}
            />
          </li>
        ))}
      </ul>
    </>
  );
}
