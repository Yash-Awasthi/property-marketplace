"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Problem } from "@/components/forms";
import type { MapPoint, Spot } from "@/components/map";
import ui from "@/components/ui.module.css";
import { signInPath, useAction } from "@/components/use";
import { api, looksSignedIn } from "@/lib/api";
import { money } from "@/lib/format";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "./search.module.css";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), { ssr: false });

type Query = Record<string, string>;

export function SaveSearch({ lang, name, filters }: { lang: Language; name: string; filters: Query }) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  if (saved) {
    return (
      <p role="status">
        {t("Saved.", "सहेजी गई।")}{" "}
        <a href={`/${lang}/account/saved`}>{t("Choose how often to be told", "सूचना कितनी बार चाहिए, चुनें")}</a>
      </p>
    );
  }
  return (
    <div>
      <button
        type="button"
        className={`${ui.button} ${ui.quiet}`}
        disabled={busy}
        onClick={async () => {
          if (!looksSignedIn()) {
            location.href = signInPath(lang);
            return;
          }
          if (await run(() => api("/me/searches", { method: "POST", body: { name: name.slice(0, 80), filters } })))
            setSaved(true);
        }}
      >
        {t("Save this search", "यह खोज सहेजें")}
      </button>
      <Problem error={error} lang={lang} />
    </div>
  );
}

interface Group {
  id: string | null;
  latitude: number;
  longitude: number;
  count: number;
  low: number;
}

/** The map is large, so on small screens it loads only when somebody asks for it. */
export function SearchMap({ lang, query, center, base }: { lang: Language; query: Query; center: Spot; base: string }) {
  const t = pick(lang);
  const [open, setOpen] = useState(Boolean(query.box || query.shape));
  const [points, setPoints] = useState<MapPoint[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [shape, setShape] = useState<Spot[]>(() =>
    (query.shape ?? "")
      .split(";")
      .filter(Boolean)
      .map((pair) => pair.split(",").map(Number) as unknown as Spot),
  );
  const [box, setBox] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  // Wide screens have room beside the list, so the map opens by itself.
  useEffect(() => {
    if (matchMedia("(min-width: 960px)").matches) setOpen(true);
  }, []);

  const view = useCallback(
    (bounds: [number, number, number, number], zoom: number) => {
      setBox(bounds.join(","));
      request.current?.abort();
      const now = new AbortController();
      request.current = now;
      const { box: _box, sort: _sort, after: _after, ...rest } = query;
      const search = new URLSearchParams({ ...rest, box: bounds.join(","), zoom: String(zoom) });
      api<{ items: Group[] }>(`/search/map?${search}`, { signal: now.signal }).then(
        ({ items }) =>
          setPoints(
            items.map((item) => ({
              id: item.id,
              at: [item.longitude, item.latitude],
              label: item.id ? money(item.low, lang) : String(item.count),
              href: item.id ? `/${lang}/property/${item.id}` : undefined,
            })),
          ),
        () => {},
      );
    },
    [query, lang],
  );

  if (!open) {
    return (
      <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => setOpen(true)}>
        {t("Show the map", "नक्शा दिखाएँ")}
      </button>
    );
  }
  const [west, south, east, north] = (query.box ?? "").split(",").map(Number);
  const start: Spot = shape[0] ?? (north ? [(west! + east!) / 2, (south! + north) / 2] : center);
  return (
    <div className={styles.map}>
      <PlaceMap
        lang={lang}
        label={t("Map of the results", "नतीजों का नक्शा")}
        center={start}
        zoom={query.locality || query.box || query.shape ? 14 : 12}
        points={points}
        shape={shape}
        onShape={drawing ? setShape : undefined}
        onView={view}
      />
      <div className={ui.row}>
        <button type="button" className={`${ui.button} ${ui.quiet} ${styles.close}`} onClick={() => setOpen(false)}>
          {t("Show the list only", "सिर्फ़ सूची दिखाएँ")}
        </button>
        {drawing ? (
          <>
            <p>{t("Tap the map to place each corner.", "हर कोना लगाने के लिए नक्शे को छुएँ।")}</p>
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              disabled={!shape.length}
              onClick={() => setShape(shape.slice(0, -1))}
            >
              {t("Remove the last corner", "आखिरी कोना हटाएँ")}
            </button>
            {shape.length > 2 && (
              <a
                className={ui.button}
                href={`${base}&shape=${shape.map((spot) => spot.map((value) => value.toFixed(5)).join(",")).join(";")}`}
              >
                {t("Search inside this shape", "इस हिस्से में खोजें")}
              </a>
            )}
          </>
        ) : (
          <>
            {box && (
              <a className={`${ui.button} ${ui.quiet}`} href={`${base}&box=${box}`}>
                {t("Search this part of the map", "नक्शे के इस हिस्से में खोजें")}
              </a>
            )}
            <button
              type="button"
              className={`${ui.button} ${ui.quiet}`}
              onClick={() => {
                setShape([]);
                setDrawing(true);
              }}
            >
              {t("Draw an area", "हिस्सा बनाएँ")}
            </button>
          </>
        )}
        {(query.box || query.shape) && <a href={base}>{t("Remove the map area", "नक्शे की शर्त हटाएँ")}</a>}
      </div>
    </div>
  );
}
