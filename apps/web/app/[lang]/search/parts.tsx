"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Problem } from "@/components/forms";
import { usefulAct } from "@/components/install-hint";
import type { MapPoint, Spot } from "@/components/map";
import ui from "@/components/ui.module.css";
import { signInPath, useAction } from "@/components/use";
import { useSearchParams } from "@/lib/address";
import { api, looksSignedIn } from "@/lib/api";
import dynamic from "@/lib/dynamic";
import { money } from "@/lib/format";
import { boxAround } from "@/lib/map-supplier";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import styles from "./search.module.css";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), { ssr: false });

type Query = Record<string, string>;

const WAIT_MS = 300;

/** Adds whether the map is open and where it stands. Addresses here always have a query already. */
const withMap = (href: string, view: string | null | undefined, at: string | null | undefined) =>
  `${href}${view ? `&view=${encodeURIComponent(view)}` : ""}${at ? `&at=${encodeURIComponent(at)}` : ""}`;

/** A link of the server that takes along where the map has been moved to since. */
export function KeptLink({ href, children }: { href: string; children: ReactNode }) {
  const now = useSearchParams();
  const url = new URL(href, "http://site");
  let changed = false;
  for (const key of ["view", "at"]) {
    const value = now.get(key);
    if (!value || url.searchParams.get(key) === value) continue;
    url.searchParams.set(key, value);
    changed = true;
  }
  return <a href={changed ? `${url.pathname}${url.search}` : href}>{children}</a>;
}

/** Without scripts a checkbox opens the panel; with them a button that says whether it is open. */
export function FilterToggle({ label, open: first }: { label: string; open: boolean }) {
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(first);
  useEffect(() => setReady(true), []);
  if (!ready) {
    return (
      <label className={styles.toggle}>
        <input type="checkbox" defaultChecked={first} />
        {label}
      </label>
    );
  }
  return (
    <button
      type="button"
      className={styles.toggle}
      aria-expanded={open}
      aria-controls="search-filters"
      onClick={() => setOpen(!open)}
    >
      {label}
    </button>
  );
}

export function SaveSearch({
  lang,
  name,
  filters,
  saved,
}: {
  lang: Language;
  name: string;
  filters: Query;
  /** The saved search this page was opened from. */
  saved?: string;
}) {
  const t = pick(lang);
  const { busy, error, run } = useAction();
  const [step, setStep] = useState<"start" | "asking" | "saved" | "changed">("start");
  const body = { name: name.slice(0, 80), filters };

  const save = async (alerts: boolean, agree = false) => {
    const done = await run(async () => {
      if (agree) await api("/me/consents", { method: "POST", body: { purpose: "alerts", given: true } });
      await api("/me/searches", { method: "POST", body: { ...body, frequency: alerts ? "daily" : "off" } });
      return true;
    });
    if (done) {
      setStep("saved");
      usefulAct();
    }
  };
  const start = async () => {
    if (!looksSignedIn()) {
      location.href = signInPath(lang);
      return;
    }
    const consents = await run(() => api<{ items: { purpose: string; given: boolean }[] }>("/me/consents"));
    if (!consents) return;
    if (consents.items.some((item) => item.purpose === "alerts" && item.given)) await save(true);
    else setStep("asking");
  };
  const change = async () => {
    if (!looksSignedIn()) {
      location.href = signInPath(lang);
      return;
    }
    const done = await run(async () => {
      await api(`/me/searches/${encodeURIComponent(saved!)}`, { method: "PATCH", body });
      return true;
    });
    if (done) setStep("changed");
  };
  const button = (text: string, onClick: () => void) => (
    <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={onClick}>
      {text}
    </button>
  );

  if (step === "saved" || step === "changed") {
    return (
      <p role="status">
        {step === "saved" ? t("Saved.", "सहेजी गई।") : t("Changed.", "बदल दी गई।")}{" "}
        <a href={`/${lang}/account/saved`}>{t("Choose how often to be told", "सूचना कितनी बार चाहिए, चुनें")}</a>
      </p>
    );
  }
  return (
    <div>
      {step === "asking" ? (
        <fieldset className={ui.group}>
          <legend>
            {t(
              "May we tell you about new properties that match this search?",
              "क्या इस खोज से मेल खाती नई संपत्तियों की खबर आपको दें?",
            )}
          </legend>
          <div className={ui.row}>
            {button(t("Yes, tell me", "हाँ, बताएँ"), () => save(true, true))}
            {button(t("Save without alerts", "बिना सूचना के सहेजें"), () => save(false))}
          </div>
        </fieldset>
      ) : (
        <div className={ui.row}>
          {saved && button(t("Change the saved search", "सहेजी हुई खोज बदलें"), change)}
          {button(t("Save this search", "यह खोज सहेजें"), start)}
        </div>
      )}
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
  exact: boolean;
  /** The area that holds what the group counts. */
  box?: string;
}

/** The closest the map goes, where a group no longer comes apart. */
const CLOSEST = 18;

/** `lng,lat,zoom,place`. A position kept for another place is not used. */
function position(at: string | undefined, locality = "") {
  const [lng, lat, zoom, place = ""] = (at ?? "").split(",");
  const numbers = [lng, lat, zoom].map((part) => (part ? Number(part) : Number.NaN));
  if (!numbers.every(Number.isFinite) || place !== locality) return undefined;
  return { center: [numbers[0]!, numbers[1]!] as Spot, zoom: numbers[2]! };
}

/** The numbers of a list with commas, or none when a part of it is not a number. */
const numbersIn = (list: string) => {
  const numbers = list.split(",").map((part) => (part.trim() ? Number(part) : Number.NaN));
  return numbers.every(Number.isFinite) ? numbers : [];
};

const corners = (shape: string) =>
  shape
    .split(";")
    .filter(Boolean)
    .map(numbersIn)
    .filter((pair) => pair.length === 2) as unknown as Spot[];

/** Puts a choice of the map into the address without loading the page again. */
function keep(key: string, value: string) {
  const url = new URL(location.href);
  url.searchParams.set(key, value);
  history.replaceState(null, "", url);
}

/** The map is large, so on small screens it loads only when somebody asks for it. */
export function SearchMap({
  lang,
  query,
  view: firstView,
  at: firstAt,
  center,
  here,
  base,
}: {
  lang: Language;
  query: Query;
  view?: string;
  at?: string;
  center: Spot;
  /** The address of this search without a map area of the view. */
  here: string;
  /** The same without a drawn shape either. */
  base: string;
}) {
  const t = pick(lang);
  const [view, setView] = useState(firstView);
  const [at, setAt] = useState(firstAt);
  const [open, setOpen] = useState(firstView === "map" || (firstView !== "list" && Boolean(query.box || query.shape)));
  const startFrom = (kept: string | undefined) => {
    const [west, south, east, north] = numbersIn(query.box ?? "");
    return (
      position(kept, query.locality) ?? {
        center:
          corners(query.shape ?? "")[0] ?? (north !== undefined ? [(west! + east!) / 2, (south! + north) / 2] : center),
        zoom: query.locality || query.box || query.shape ? 14 : 12,
      }
    );
  };
  const [start, setStart] = useState<{ center: Spot; zoom: number }>(() => startFrom(firstAt));
  const [points, setPoints] = useState<MapPoint[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [shape, setShape] = useState<Spot[]>(() => corners(query.shape ?? ""));
  /** The part of the map in view. Empty until there is a map. */
  const [box, setBox] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The first report is the map as it opened, which is not a move. */
  const reported = useRef(false);
  const stop = useCallback(() => {
    clearTimeout(timer.current);
    request.current?.abort();
  }, []);
  useEffect(() => stop, [stop]);
  // Wide screens have room beside the list, so the map opens by itself.
  useEffect(() => {
    if (firstView !== "list" && matchMedia("(min-width: 960px)").matches) setOpen(true);
  }, [firstView]);

  const moved = useCallback(
    (bounds: [number, number, number, number], zoom: number) => {
      setBox(bounds.join(","));
      stop();
      const now = new AbortController();
      request.current = now;
      const byMove = reported.current;
      reported.current = true;
      timer.current = setTimeout(() => {
        if (byMove) {
          const [west, south, east, north] = bounds;
          const middle = [(west + east) / 2, (south + north) / 2].map((value) => value.toFixed(5));
          const next = [...middle, Math.round(zoom * 10) / 10, query.locality ?? ""].join(",");
          setAt(next);
          keep("at", next);
        }
        const { sort: _sort, ...rest } = query;
        const search = new URLSearchParams({ ...rest, box: bounds.join(","), zoom: String(zoom) });
        api<{ items: Group[] }>(`/search/map?${search}`, { signal: now.signal }).then(
          ({ items }) => {
            const address = new URLSearchParams(location.search);
            const list = withMap(here, address.get("view"), address.get("at"));
            setPoints(
              items.map((item) => {
                const spot: Spot = [item.longitude, item.latitude];
                // A group known only by its locality never comes apart, so it opens as a list.
                const href = item.id
                  ? `/${lang}/property/${item.id}`
                  : item.exact && zoom < CLOSEST
                    ? undefined
                    : `${list}&box=${item.box ?? boxAround(spot)}`;
                return {
                  id: item.id,
                  at: spot,
                  label: item.id ? money(item.low, lang) : String(item.count),
                  href,
                  count: item.id ? undefined : item.count,
                  exact: item.exact,
                };
              }),
            );
          },
          () => {},
        );
      }, WAIT_MS);
    },
    [query, lang, here, stop],
  );

  const show = (next: boolean) => {
    const choice = next ? "map" : "list";
    setView(choice);
    keep("view", choice);
    if (next) setStart(startFrom(at));
    else {
      stop();
      reported.current = false;
      setBox(null);
      setPoints([]);
      setDrawing(false);
      setShape(corners(query.shape ?? ""));
    }
    setOpen(next);
  };
  const button = (text: string, onClick: () => void, disabled = false) => (
    <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={disabled} onClick={onClick}>
      {text}
    </button>
  );
  // The form and the order button send these along.
  const held = (
    <>
      {view && <input type="hidden" name="view" value={view} form="search-filters" />}
      {at && <input type="hidden" name="at" value={at} form="search-filters" />}
    </>
  );

  if (!open) {
    return (
      <>
        {held}
        {button(t("Show the map", "नक्शा दिखाएँ"), () => show(true))}
      </>
    );
  }
  const searchHere = withMap(base, view, at);
  return (
    <div className={styles.map}>
      {held}
      <PlaceMap
        lang={lang}
        label={t("Map of the results", "नतीजों का नक्शा")}
        center={start.center}
        zoom={start.zoom}
        points={points}
        shape={shape}
        onShape={drawing ? setShape : undefined}
        onView={moved}
      />
      <div className={ui.row}>
        <button type="button" className={`${ui.button} ${ui.quiet} ${styles.close}`} onClick={() => show(false)}>
          {t("Show the list only", "सिर्फ़ सूची दिखाएँ")}
        </button>
        {drawing ? (
          <>
            <p>{t("Tap the map to place each corner.", "हर कोना लगाने के लिए नक्शे को छुएँ।")}</p>
            {button(t("Remove the last corner", "आखिरी कोना हटाएँ"), () => setShape(shape.slice(0, -1)), !shape.length)}
            {button(t("Stop drawing", "बनाना छोड़ें"), () => {
              setDrawing(false);
              setShape(corners(query.shape ?? ""));
            })}
            {shape.length > 2 && (
              <a
                className={ui.button}
                href={`${searchHere}&shape=${shape.map((spot) => spot.map((value) => value.toFixed(5)).join(",")).join(";")}`}
              >
                {t("Search inside this shape", "इस हिस्से में खोजें")}
              </a>
            )}
          </>
        ) : (
          box && (
            <>
              <a className={`${ui.button} ${ui.quiet}`} href={`${searchHere}&box=${box}`}>
                {t("Search this part of the map", "नक्शे के इस हिस्से में खोजें")}
              </a>
              {button(t("Draw an area", "हिस्सा बनाएँ"), () => {
                setShape([]);
                setDrawing(true);
              })}
            </>
          )
        )}
        {(query.box || query.shape) && <a href={searchHere}>{t("Remove the map area", "नक्शे की शर्त हटाएँ")}</a>}
      </div>
    </div>
  );
}
