"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { Field, Problem } from "@/components/forms";
import type { Spot } from "@/components/map";
import ui from "@/components/ui.module.css";
import { signInPath, useAction, useKept } from "@/components/use";
import { api, looksSignedIn } from "@/lib/api";
import { choose, chosen } from "@/lib/compare";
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
