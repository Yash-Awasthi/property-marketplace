"use client";

import { useEffect, useRef, useState } from "react";
import { BlockedNote, useBlocked } from "@/components/blocked";
import { Field, Problem } from "@/components/forms";
import { usefulAct } from "@/components/install-hint";
import type { Spot } from "@/components/map";
import { PlaceInput } from "@/components/place-input";
import ui from "@/components/ui.module.css";
import { signInPath, useAction, useKept } from "@/components/use";
import { api, looksSignedIn } from "@/lib/api";
import { choose, comparing } from "@/lib/compare";
import dynamic from "@/lib/dynamic";
import { distance } from "@/lib/format";
import { landFact, recordDates } from "@/lib/land-text";
import { connect } from "@/lib/live";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import type { Locality } from "@/lib/types";
import styles from "./property.module.css";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), { ssr: false });

/** Each map load is paid for, so it waits until the reader is near or asks for it. */
export function PropertyMap({
  lang,
  at,
  shape,
  exact = true,
  place,
}: {
  lang: Language;
  at: Spot;
  shape: Spot[];
  /** False: `at` is the middle of the locality. */
  exact?: boolean;
  /** The name of the locality, for the map of a place without a public pin. */
  place?: string;
}) {
  const t = pick(lang);
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    setMounted(true);
    if (typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && setWanted(true), {
      rootMargin: "300px",
    });
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  const zoom = exact ? 16 : 14;
  const [points] = useState([{ id: null, at, label: exact ? t("Here", "यहाँ") : t("Locality", "इलाका") }]);
  return (
    <div ref={ref} style={{ minHeight: mounted ? 380 : undefined }}>
      {wanted ? (
        <PlaceMap
          lang={lang}
          center={at}
          zoom={zoom}
          shape={shape}
          points={points}
          label={exact ? t("Map with the exact place", "सही जगह का नक्शा") : t("Map of the locality", "इलाके का नक्शा")}
        />
      ) : (
        mounted && (
          <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setWanted(true)}>
            {t("Show the map", "नक्शा दिखाएँ")}
          </button>
        )
      )}
      <a
        className={styles.rera}
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(exact || !place ? `${at[1]},${at[0]}` : place)}`}
        rel="noreferrer"
        target="_blank"
      >
        {exact
          ? `${t("Open in a full map", "पूरे नक्शे में खोलें")} (${at[1].toFixed(5)}, ${at[0].toFixed(5)})`
          : t("Open a map of the locality", "इलाके का नक्शा खोलें")}
      </a>
    </div>
  );
}

export function Save({ lang, id, saved }: { lang: Language; id: string; saved: boolean }) {
  const t = pick(lang);
  const [on, setOn] = useState(saved);
  const { busy, error, run } = useAction();
  // The page is the same for everyone, so the browser asks what is the reader's own. It also counts the view.
  useEffect(() => {
    api<{ saved: boolean }>(`/properties/${id}/mine`).then(
      (mine) => setOn(mine.saved),
      () => {},
    );
  }, [id]);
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
          if (!done) return;
          setOn(!on);
          if (!on) usefulAct();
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
  const { busy, error, run } = useAction();
  useEffect(() => {
    comparing().then(setIds, () => {});
  }, []);
  const on = ids.includes(id);
  return (
    <>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        aria-pressed={on}
        disabled={busy || (!on && ids.length >= 4)}
        onClick={() => run(async () => setIds(await choose(id, !on)))}
      >
        {on ? t("Remove from comparison", "तुलना से हटाएँ") : t("Compare", "तुलना करें")}
      </button>
      {ids.length > 1 && (
        <a href={`/${lang}/compare?ids=${ids.join(",")}`}>
          {t(`Compare ${ids.length} properties`, `${ids.length} संपत्तियों की तुलना देखें`)}
        </a>
      )}
      <Problem error={error} lang={lang} />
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
  const [picked, setPicked] = useState<Locality | null>(null);
  const [metres, setMetres] = useState<number | null>(null);
  const [failed, setFailed] = useState<"refused" | "unknown" | "distance" | null>(null);
  useEffect(() => {
    if (!place) return;
    const stop = new AbortController();
    api<{ chosen: { metres: number } | null }>(
      `/properties/${id}/distances?latitude=${place.latitude}&longitude=${place.longitude}`,
      { signal: stop.signal },
    ).then(
      (reply) => {
        setMetres(reply.chosen?.metres ?? null);
        setFailed(null);
      },
      () => {
        if (stop.signal.aborted) return;
        setMetres(null);
        setFailed("distance");
      },
    );
    return () => stop.abort();
  }, [id, place]);
  const here = () => {
    setFailed(null);
    if (!navigator.geolocation) return setFailed("unknown");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPicked(null);
        setPlace({
          name: t("Where I was", "जहाँ मैं था/थी"),
          latitude: Number(coords.latitude.toFixed(4)),
          longitude: Number(coords.longitude.toFixed(4)),
        });
      },
      // 1 is a refusal. Anything else means the device could not tell.
      (problem) => setFailed(problem.code === 1 ? "refused" : "unknown"),
      { timeout: 15_000 },
    );
  };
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
          value={picked}
          onChange={(next) => {
            setPicked(next);
            setPlace({
              name: (lang === "hi" && next.nameHi) || next.nameEn,
              latitude: next.latitude,
              longitude: next.longitude,
            });
          }}
          onClear={() => setPicked(null)}
        />
        <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={here}>
          {t("Use where I am now", "मेरी अभी की जगह लें")}
        </button>
        <p role="status">
          {failed === "refused" &&
            t(
              "Your browser did not share your location. Allow it in the browser settings, or type a place above.",
              "आपके ब्राउज़र ने आपकी जगह नहीं बताई। ब्राउज़र की सेटिंग में अनुमति दें, या ऊपर कोई जगह लिखें।",
            )}
          {failed === "unknown" &&
            t("Your location could not be found. Type a place above.", "आपकी जगह पता नहीं चल सकी। ऊपर कोई जगह लिखें।")}
          {failed === "distance" &&
            t("The distance could not be worked out. Try again.", "दूरी पता नहीं चल सकी। फिर कोशिश करें।")}
        </p>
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
  interface Saved {
    source: string;
    fetchedAt: string;
    recordedOn: string | null;
    isCertified: boolean;
    record: Record<string, string>;
  }
  const [reply, setReply] = useState<{ record: Saved | null; records?: Saved[] } | null>(null);
  const { busy, error, run } = useAction();
  const records = reply?.records ?? (reply?.record ? [reply.record] : []);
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
      {records.length > 1 && (
        <p className={ui.note}>
          {t(
            `The source gave ${records.length} records for this number. Ask the seller which one is this land.`,
            `इस नंबर के लिए स्रोत से ${records.length} रिकॉर्ड मिले। विक्रेता से पूछें कि यह ज़मीन कौन-सा है।`,
          )}
        </p>
      )}
      {records.map((saved, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes
        <div key={index}>
          <dl className={ui.facts}>
            {Object.entries(saved.record).map(([name, value]) => {
              const [label, text] = landFact(lang, name, value);
              return (
                <div key={name}>
                  <dt>{label}</dt>
                  <dd>{text}</dd>
                </div>
              );
            })}
          </dl>
          <p className={ui.help}>
            {t("Source:", "स्रोत:")} {saved.source}, {recordDates(lang, saved)}.{" "}
            {saved.isCertified
              ? t("The source says this is a certified copy.", "स्रोत के अनुसार यह प्रमाणित प्रति है।")
              : t(
                  "This is not a certified copy. Get one from the tehsil before you pay.",
                  "यह प्रमाणित प्रति नहीं है। पैसे देने से पहले तहसील से प्रमाणित प्रति लें।",
                )}
          </p>
        </div>
      ))}
    </section>
  );
}

export function Contact({
  lang,
  offerId,
  sellerId,
  name,
}: {
  lang: Language;
  offerId: string;
  sellerId: string;
  name: string;
}) {
  const blocked = useBlocked(sellerId);
  const t = pick(lang);
  const [open, setOpen] = useState(false);
  const [text, setText, forget] = useKept(
    `contact:${offerId}`,
    t("Is this still available? I would like to see it.", "क्या यह अभी उपलब्ध है? मैं इसे देखना चाहता/चाहती हूँ।"),
  );
  // The same text sent again keeps its id, so a lost answer never makes two messages.
  const sent = useRef<{ text: string; id: string }>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const { busy, error, run } = useAction();
  const anchor = `contact-${offerId}`;
  useEffect(() => {
    const asked = () => location.hash === `#${anchor}` && looksSignedIn() && setOpen(true);
    asked();
    window.addEventListener("hashchange", asked);
    return () => window.removeEventListener("hashchange", asked);
  }, [anchor]);
  useEffect(() => {
    if (open) box.current?.focus();
  }, [open]);
  if (blocked) return <BlockedNote lang={lang} />;
  if (!open) {
    return (
      <button
        type="button"
        id={anchor}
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
      id={anchor}
      className={ui.stack}
      onSubmit={async (event) => {
        event.preventDefault();
        if (sent.current?.text !== text) sent.current = { text, id: crypto.randomUUID() };
        const { id } = sent.current;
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
            ref={box}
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
