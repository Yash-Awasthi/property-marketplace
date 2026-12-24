"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Field, Problem } from "@/components/forms";
import type { Spot } from "@/components/map";
import { PlaceInput } from "@/components/place-input";
import ui from "@/components/ui.module.css";
import { signInPath, useAction, useKept } from "@/components/use";
import { api, looksSignedIn } from "@/lib/api";
import { choose, chosen } from "@/lib/compare";
import { day, distance } from "@/lib/format";
import { connect } from "@/lib/live";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), { ssr: false });

/** Waits until the reader is near, so the map never slows the first screen. */
export function PropertyMap({ lang, at, shape }: { lang: Language; at: Spot; shape: Spot[] }) {
  const t = pick(lang);
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), {
      rootMargin: "300px",
    });
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  const [points] = useState([{ id: null, at, label: t("Here", "यहाँ") }]);
  return (
    <div ref={ref} style={{ minHeight: 380 }}>
      {near && (
        <PlaceMap
          lang={lang}
          center={at}
          zoom={16}
          shape={shape}
          points={points}
          label={t("Map with the exact place", "सही जगह का नक्शा")}
        />
      )}
      <a
        href={`https://www.openstreetmap.org/?mlat=${at[1]}&mlon=${at[0]}#map=17/${at[1]}/${at[0]}`}
        rel="noreferrer"
        target="_blank"
      >
        {t("Open in a full map", "पूरे नक्शे में खोलें")} ({at[1].toFixed(5)}, {at[0].toFixed(5)})
      </a>
    </div>
  );
}

export function Save({ lang, id, saved }: { lang: Language; id: string; saved: boolean }) {
  const t = pick(lang);
  const [on, setOn] = useState(saved);
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        aria-pressed={on}
        disabled={busy}
        onClick={async () => {
          if (!looksSignedIn()) {
            location.href = signInPath(lang);
            return;
          }
          const done = await run(async () => {
            await api(`/me/saved/${id}`, { method: on ? "DELETE" : "PUT" });
            return true;
          });
          if (done) setOn(!on);
        }}
      >
        {on ? t("Saved", "सहेजी हुई") : t("Save", "सहेजें")}
      </button>
      <Problem error={error} lang={lang} />
    </>
  );
}

export function Compare({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => setIds(chosen()), []);
  const on = ids.includes(id);
  return (
    <>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        aria-pressed={on}
        disabled={!on && ids.length >= 4}
        onClick={() => setIds(choose(on ? ids.filter((item) => item !== id) : [...ids, id]))}
      >
        {on ? t("Remove from comparison", "तुलना से हटाएँ") : t("Compare", "तुलना करें")}
      </button>
      {ids.length > 1 && (
        <a href={`/${lang}/compare?ids=${ids.join(",")}`}>
          {t(`Compare ${ids.length} properties`, `${ids.length} संपत्तियों की तुलना देखें`)}
        </a>
      )}
    </>
  );
}

/** Says when a price or status changed while the page is open. */
export function LiveNote({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    const live = connect({
      onOpen: (send) => send({ type: "property.watch", propertyId: id }),
      onEvent: (event) => event.type === "offer.changed" && setChanged(true),
    });
    return () => live.close();
  }, [id]);
  return (
    <div role="status">
      {changed && (
        <p className={ui.note}>
          {t("A price or status changed just now.", "अभी-अभी कीमत या स्थिति बदली है।")}{" "}
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => location.reload()}>
            {t("Show the new page", "नया पेज दिखाएँ")}
          </button>
        </p>
      )}
    </div>
  );
}

interface Chosen {
  name: string;
  latitude: number;
  longitude: number;
}

/** Distance to a place the reader cares about, kept on this device only. */
export function MyPlace({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [place, setPlace] = useKept<Chosen | null>("my-place", null);
  const [metres, setMetres] = useState<number | null>(null);
  useEffect(() => {
    if (!place) return;
    const stop = new AbortController();
    api<{ chosen: { metres: number } | null }>(
      `/properties/${id}/distances?latitude=${place.latitude}&longitude=${place.longitude}`,
      { signal: stop.signal },
    ).then(
      (reply) => setMetres(reply.chosen?.metres ?? null),
      () => {},
    );
    return () => stop.abort();
  }, [id, place]);
  const here = () =>
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) =>
        setPlace({
          name: t("Where I was", "जहाँ मैं था/थी"),
          latitude: Number(coords.latitude.toFixed(4)),
          longitude: Number(coords.longitude.toFixed(4)),
        }),
      () => {},
    );
  return (
    <details>
      <summary>
        {place && metres !== null
          ? t(
              `${place.name}: ${distance(metres, lang)} in a straight line`,
              `${place.name}: सीधी रेखा में ${distance(metres, lang)}`,
            )
          : t("Distance to your office, school or home", "आपके दफ़्तर, स्कूल या घर से दूरी")}
      </summary>
      <div className={ui.stack}>
        <PlaceInput
          lang={lang}
          value={null}
          onChange={(next) =>
            setPlace({
              name: (lang === "hi" && next.nameHi) || next.nameEn,
              latitude: next.latitude,
              longitude: next.longitude,
            })
          }
        />
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={here}>
          {t("Use where I am now", "मेरी अभी की जगह लें")}
        </button>
        {place && (
          <a href={`/${lang}/search?near=${place.longitude},${place.latitude}&within=5`}>
            {t(`Search within 5 km of ${place.name}`, `${place.name} से 5 कि.मी. में खोजें`)}
          </a>
        )}
      </div>
    </details>
  );
}

export function LandRecord({ lang, id }: { lang: Language; id: string }) {
  const t = pick(lang);
  const [reply, setReply] = useState<{
    record: { source: string; fetchedAt: string; record: Record<string, string> } | null;
  } | null>(null);
  const { busy, error, run } = useAction();
  return (
    <section className={ui.section} id="papers">
      <h2>{t("Land record", "भूमि रिकॉर्ड")}</h2>
      {!reply && (
        <button
          type="button"
          className={`${ui.button} ${ui.quiet}`}
          disabled={busy}
          onClick={() =>
            looksSignedIn()
              ? run(async () => setReply(await api(`/properties/${id}/land-record`)))
              : location.assign(signInPath(lang))
          }
        >
          {t("Show the saved record", "सहेजा हुआ रिकॉर्ड दिखाएँ")}
        </button>
      )}
      <Problem error={error} lang={lang} />
      {reply && !reply.record && (
        <p role="status">
          {t(
            "No record is saved. Ask the seller, or see it on the state's own site.",
            "कोई रिकॉर्ड सहेजा नहीं है। विक्रेता से माँगें, या राज्य की अपनी साइट पर देखें।",
          )}
        </p>
      )}
      {reply?.record && (
        <>
          <dl className={ui.facts}>
            {Object.entries(reply.record.record).map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className={ui.help}>
            {t("Source:", "स्रोत:")} {reply.record.source}, {day(reply.record.fetchedAt, lang)}.{" "}
            {t(
              "This is not a certified copy. Get one from the tehsil before you pay.",
              "यह प्रमाणित प्रति नहीं है। पैसे देने से पहले तहसील से प्रमाणित प्रति लें।",
            )}
          </p>
        </>
      )}
    </section>
  );
}

export function Contact({ lang, offerId, name }: { lang: Language; offerId: string; name: string }) {
  const t = pick(lang);
  const [open, setOpen] = useState(false);
  const [text, setText, forget] = useKept(
    `contact:${offerId}`,
    t("Is this still available? I would like to see it.", "क्या यह अभी उपलब्ध है? मैं इसे देखना चाहता/चाहती हूँ।"),
  );
  const [id] = useState(() => (typeof crypto === "undefined" ? "" : crypto.randomUUID()));
  const { busy, error, run } = useAction();
  if (!open) {
    return (
      <button
        type="button"
        className={ui.button}
        onClick={() => (looksSignedIn() ? setOpen(true) : location.assign(signInPath(lang)))}
      >
        {t("Contact", "संपर्क करें")}
        <span className={ui.hidden}> {name}</span>
      </button>
    );
  }
  return (
    <form
      className={ui.stack}
      onSubmit={async (event) => {
        event.preventDefault();
        const reply = await run(() =>
          api<{ id: string }>(`/offers/${offerId}/conversations`, {
            method: "POST",
            body: { message: { id, body: text } },
          }),
        );
        if (reply) {
          forget();
          location.assign(`/${lang}/account/messages/${reply.id}`);
        }
      }}
    >
      <Field
        label={t(`Message to ${name}`, `${name} को संदेश`)}
        help={t("Your phone number is not shown.", "आपका फ़ोन नंबर नहीं दिखेगा।")}
      >
        {(field) => (
          <textarea
            {...field}
            value={text}
            maxLength={4000}
            required
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
      <Problem error={error} lang={lang} />
      <button type="submit" className={ui.button} disabled={busy}>
        {busy ? t("Sending", "भेजा जा रहा है") : t("Send", "भेजें")}
      </button>
    </form>
  );
}
