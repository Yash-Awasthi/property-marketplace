"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapGround } from "@/components/bones";
import { Problem } from "@/components/forms";
import { Icon } from "@/components/icon";
import type { IconName } from "@/components/icon-names";
import type { MapPoint, Spot } from "@/components/map";
import { MapArea, type Picked } from "@/components/map-area";
import ui from "@/components/ui.module.css";
import { signInPath, useAction } from "@/components/use";
import { api, looksSignedIn } from "@/lib/api";
import dynamic from "@/lib/dynamic";
import { money } from "@/lib/format";
import { type Bounds, boxAround } from "@/lib/map-supplier";
import { pick } from "@/lib/pick";
import { isSimple, MOST_KM2, simpler, squareIn, squareKm } from "@/lib/ring";
import { fit } from "@/lib/scale";
import type { Language } from "@/lib/site";
import { usefulAct } from "@/lib/useful";
import styles from "./search.module.css";

const PlaceMap = dynamic(() => import("@/components/map").then((module) => module.PlaceMap), {
  ssr: false,
  meanwhile: <MapGround />,
});

type Query = Record<string, string>;

const WAIT_MS = 300;

/** Adds whether the map is open and where it stands. Addresses here always have a query already. */
const withMap = (href: string, view: string | null | undefined, at: string | null | undefined) =>
  `${href}${view ? `&view=${encodeURIComponent(view)}` : ""}${at ? `&at=${encodeURIComponent(at)}` : ""}`;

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
  const button = (text: string, onClick: () => void, icon?: IconName) => (
    <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={busy} onClick={onClick}>
      {icon && <Icon name={icon} />}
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
          {button(t("Save this search", "यह खोज सहेजें"), start, "bell")}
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

/** What the map last told of its view. */
const sides = (box: string | null) => numbersIn(box ?? "") as unknown as Bounds;

const corners = (shape: string) =>
  shape
    .split(";")
    .filter(Boolean)
    .map(numbersIn)
    .filter((pair) => pair.length === 2) as unknown as Spot[];

/** The search by distance as a ring of corners, which the map draws like any other shape. */
function circleAround(near: string, kilometres: number): Spot[] | null {
  const [lng, lat] = numbersIn(near);
  if (lng === undefined || lat === undefined) return null;
  const up = kilometres / 111.2;
  const across = up / Math.cos((lat * Math.PI) / 180);
  return Array.from({ length: 48 }, (_, at): Spot => {
    const turn = (at / 48) * 2 * Math.PI;
    return [lng + across * Math.cos(turn), lat + up * Math.sin(turn)];
  });
}

/** Puts a choice of the map into the address without loading the page again. */
function keep(key: string, value: string) {
  const url = new URL(location.href);
  url.searchParams.set(key, value);
  history.replaceState(null, "", url);
}

export interface Card {
  id: string;
  at: Spot;
  low: number;
}

const FULL = 0.55;

/** The address of a list of results, whatever the map does beside it. */
function listAddress() {
  const { searchParams } = new URL(location.href);
  for (const key of ["view", "at"]) searchParams.delete(key);
  searchParams.sort();
  return searchParams.toString();
}

/**
 * Gives the list and its map the whole screen, one beside the other. The list stays where it is in the page, so nothing
 * is loaded again; the rest of the page rests meanwhile. Returns the properties in sight, in the order of the list.
 */
function useLarge(large: boolean, label: string, first: Card[], close: () => void) {
  const [cards, setCards] = useState(first);
  const holder = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    const split = holder.current?.closest<HTMLElement>("[data-beside]");
    if (!large || !split) return;
    const top = scrollY;
    const page = document.documentElement;
    const resting: HTMLElement[] = [];
    for (let part: HTMLElement = split; part !== document.body && part.parentElement; part = part.parentElement) {
      for (const other of part.parentElement.children) {
        if (other === part || !(other instanceof HTMLElement) || other.inert) continue;
        other.inert = true;
        resting.push(other);
      }
    }
    // It says "kept" when the page came with it, and then nothing needs to grow.
    split.dataset.large ??= "";
    page.dataset.large = "";
    split.role = "dialog";
    split.ariaModal = "true";
    split.ariaLabel = label;
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) shut.current();
    };
    const outside = (event: PointerEvent) => {
      if (!split.contains(event.target as Node)) shut.current();
    };
    document.addEventListener("keydown", keys);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", keys);
      document.removeEventListener("pointerdown", outside);
      for (const other of resting) other.inert = false;
      delete split.dataset.large;
      delete page.dataset.large;
      split.role = null;
      split.ariaModal = null;
      split.ariaLabel = null;
      scrollTo({ top, behavior: "instant" });
    };
  }, [large, label]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: other cards are other elements to look at
  useEffect(() => {
    const list = holder.current?.closest("[data-beside]")?.lastElementChild;
    if (!large || !list) return;
    const all = [...list.querySelectorAll<HTMLElement>("[data-card]")];
    let frame = 0;
    const look = () => {
      frame = 0;
      const pane = list.getBoundingClientRect();
      const inside = all.map((card) => {
        const { top, bottom, height } = card.getBoundingClientRect();
        // A card can be higher than the list on a phone.
        return (Math.min(bottom, pane.bottom) - Math.max(top, pane.top)) / Math.min(height, pane.height);
      });
      const most = Math.max(...inside);
      const now = all.filter((_, at) => inside[at]! >= FULL || (most > 0 && inside[at] === most));
      const ids = now.map((card) => card.dataset.card!);
      setSeen((old) => (old.join() === ids.join() ? old : ids));
    };
    const scrolled = () => {
      frame ||= requestAnimationFrame(look);
    };
    list.addEventListener("scroll", scrolled, { passive: true });
    look();
    return () => {
      cancelAnimationFrame(frame);
      list.removeEventListener("scroll", scrolled);
      setSeen([]);
    };
  }, [large, cards]);

  // Pages that were turned here are one document to the browser, also after a reload, so the way back is loaded.
  const listed = useRef("");
  useEffect(() => {
    listed.current = listAddress();
    const back = () => {
      if (listAddress() !== listed.current) location.reload();
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);

  // The next page of results comes into the list alone, and the map stays.
  useEffect(() => {
    const list = holder.current?.closest("[data-beside]")?.lastElementChild;
    if (!large || !(list instanceof HTMLElement)) return;
    const turn = async (event: MouseEvent) => {
      const link = (event.target as Element).closest<HTMLAnchorElement>("[data-pages] a");
      if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (list.ariaBusy === "true") return;
      list.ariaBusy = "true";
      const { href } = link;
      try {
        const reply = await fetch(href);
        if (!reply.ok) throw new Error(`Results: ${reply.status}`);
        const page = new DOMParser().parseFromString(await reply.text(), "text/html");
        const next = page.querySelector<HTMLElement>("[data-beside]")!.lastElementChild as HTMLElement;
        // Closed or left meanwhile.
        if (!list.isConnected || !holder.current) return;
        const found: Card[] = JSON.parse(next.dataset.cards!);
        list.replaceChildren(...[...next.childNodes].map((node) => document.importNode(node, true)));
        list.scrollTop = 0;
        list.tabIndex = -1;
        list.focus({ preventScroll: true });
        const address = new URL(href);
        for (const key of ["view", "at"]) {
          const now = new URL(location.href).searchParams.get(key);
          if (now) address.searchParams.set(key, now);
        }
        history.pushState(null, "", address);
        listed.current = listAddress();
        document.dispatchEvent(new Event("new-cards"));
        setCards(found);
      } catch {
        location.href = href;
      } finally {
        list.ariaBusy = null;
      }
    };
    list.addEventListener("click", turn);
    return () => list.removeEventListener("click", turn);
  }, [large]);
  return { holder, seen, cards };
}

/** The map is large, so on small screens it loads only when somebody asks for it. */
export function SearchMap({
  lang,
  query,
  view: firstView,
  at: firstAt,
  center,
  cards: firstCards,
  here,
  base,
}: {
  lang: Language;
  query: Query;
  view?: string;
  at?: string;
  center: Spot;
  /** The results of this page, by where they stand. */
  cards: Card[];
  /** The address of this search without a map area of the view. */
  here: string;
  /** The same without a drawn shape either. */
  base: string;
}) {
  const t = pick(lang);
  const [view, setView] = useState(firstView);
  const [at, setAt] = useState(firstAt);
  const [open, setOpen] = useState(
    ["map", "large"].includes(firstView ?? "") || (firstView !== "list" && Boolean(query.box || query.shape)),
  );
  const startFrom = (kept: string | undefined) => {
    const [west, south, east, north] = numbersIn(query.box ?? "");
    const [lng, lat] = numbersIn(query.near ?? "");
    if (lng !== undefined && lat !== undefined) return { center: [lng, lat] as Spot, zoom: 12 };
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
  const [large, setLarge] = useState(false);
  // Only now, because it changes the page around this part.
  useEffect(() => setLarge(firstView === "large"), [firstView]);
  const resize = useCallback((next: boolean) => {
    setLarge(next);
    setView(next ? "large" : "map");
    keep("view", next ? "large" : "map");
  }, []);
  const { holder, seen, cards } = useLarge(large && open, t("Results and map", "नतीजे और नक्शा"), firstCards, () =>
    resize(false),
  );
  const inSight = useMemo(
    () =>
      seen.length
        ? [
            ...points.filter(({ id }) => !id || !seen.includes(id)),
            ...cards
              .filter(({ id }) => seen.includes(id))
              .map(({ id, at, low }) => ({
                id,
                at,
                label: money(low, lang),
                href: `/${lang}/property/${id}`,
                lit: true,
              })),
          ]
        : points,
    [points, cards, seen, lang],
  );
  const [drawing, setDrawing] = useState(false);
  const [moving, setMoving] = useState(false);
  const circle = query.near ? circleAround(query.near, Number(query.within) || 5) : null;
  const [shape, setShape] = useState<Spot[]>(() => corners(query.shape ?? ""));
  /** The part of the map in view. Empty until there is a map. */
  const [box, setBox] = useState<string | null>(null);
  const [area, setArea] = useState<Picked>();
  const first = seen[0];
  // The map follows the list, but only when the first one in sight is not on it, and never while a shape is drawn.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list moves the map, the map does not move itself
  useEffect(() => {
    const card = cards.find(({ id }) => id === first);
    const [west, south, east, north] = numbersIn(box ?? "");
    if (!card || drawing || north === undefined) return;
    const [across, up] = [(east! - west!) * 0.08, (north - south!) * 0.08];
    const [lng, lat] = card.at;
    if (lng < west! + across || lng > east! - across || lat < south! + up || lat > north - up)
      setStart((now) => ({ ...now, center: card.at }));
  }, [first, Boolean(box)]);
  const request = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Where the map opened or was last moved to. A map also reports a box of another size, which is not a move. */
  const stands = useRef<number[]>(undefined);
  const stop = useCallback(() => {
    clearTimeout(timer.current);
    request.current?.abort();
  }, []);
  useEffect(() => stop, [stop]);
  // Wide screens have room beside the list, so the map opens by itself.
  useEffect(() => {
    if (firstView !== "list" && matchMedia(fit("(min-width: 960px)")).matches) setOpen(true);
  }, [firstView]);

  const moved = useCallback(
    (bounds: [number, number, number, number], zoom: number, middle: Spot) => {
      setBox(bounds.join(","));
      stop();
      const now = new AbortController();
      request.current = now;
      const place = [...middle, zoom];
      const before = stands.current ?? place;
      stands.current = before;
      timer.current = setTimeout(() => {
        if (place.some((value, index) => Math.abs(value - before[index]!) > 1e-6)) {
          stands.current = place;
          const spot = middle.map((value) => value.toFixed(5));
          const next = [...spot, Math.round(zoom * 10) / 10, query.locality ?? ""].join(",");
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
      stands.current = undefined;
      setBox(null);
      setPoints([]);
      setDrawing(false);
      setShape(corners(query.shape ?? ""));
    }
    setOpen(next);
  };
  const button = (text: string, onClick: () => void, disabled = false, icon?: IconName) => (
    <button type="button" className={`${ui.button} ${ui.quiet}`} disabled={disabled} onClick={onClick}>
      {icon && <Icon name={icon} />}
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
        {button(t("Show the map", "नक्शा दिखाएँ"), () => show(true), false, "map-trifold")}
      </>
    );
  }
  const searchHere = withMap(base, view, at);
  const inShape = `${searchHere}&shape=${shape.map((spot) => spot.map((value) => value.toFixed(5)).join(",")).join(";")}`;
  const crossed = shape.length > 2 && !isSimple(shape);
  const tooBig = shape.length > 2 && squareKm(shape) > MOST_KM2;
  return (
    <div className={styles.map} ref={holder}>
      {held}
      {box && !circle && (
        <MapArea
          lang={lang}
          near={start.center}
          onArea={(next) => {
            setArea(next);
            setDrawing(false);
            setShape(next.ring ?? []);
          }}
        />
      )}
      <PlaceMap
        lang={lang}
        label={t("Map of the results", "नतीजों का नक्शा")}
        center={start.center}
        zoom={start.zoom}
        points={inSight}
        large={large}
        onLarge={resize}
        shape={circle ?? shape}
        area={area?.box}
        onEdit={drawing ? setShape : undefined}
        onShape={
          moving
            ? (spots) => {
                const spot = spots.at(-1);
                if (!spot) return;
                const go = new URL(location.href);
                go.searchParams.set("near", spot.map((value) => value.toFixed(4)).join(","));
                go.searchParams.delete("after");
                location.assign(go);
              }
            : undefined
        }
        onView={moved}
      />
      <div className={ui.row}>
        {!drawing && !large && (
          <button type="button" className={`${ui.button} ${ui.quiet} ${styles.close}`} onClick={() => show(false)}>
            <Icon name="list" />
            {t("Show the list only", "सिर्फ़ सूची दिखाएँ")}
          </button>
        )}
        {circle ? (
          moving ? (
            <p>{t("Tap the map where the middle should be.", "जहाँ बीच होना चाहिए, वहाँ नक्शे को छुएँ।")}</p>
          ) : (
            button(t("Move the pin", "पिन खिसकाएँ"), () => setMoving(true))
          )
        ) : drawing ? (
          <>
            <p className={styles.hint} role="status">
              {crossed
                ? t("The lines cross. Move a corner until they do not.", "रेखाएँ एक-दूसरे को काटती हैं। कोई कोना खिसकाएँ।")
                : tooBig
                  ? t("This area is too large to search. Make it smaller.", "यह हिस्सा खोज के लिए बहुत बड़ा है। इसे छोटा करें।")
                  : t(
                      "Drag the corners, or the shape itself. Press a corner to add or remove one.",
                      "कोनों को या पूरे आकार को खींचें। कोना जोड़ने या हटाने के लिए कोने को दबाएँ।",
                    )}
            </p>
            {!crossed && !tooBig && (
              <a className={ui.button} href={inShape}>
                {t("Search inside this shape", "इस हिस्से में खोजें")}
              </a>
            )}
            {button(t("Back to a square", "फिर से चौकोर"), () => setShape(squareIn(sides(box))))}
            {button(t("Cancel", "रद्द करें"), () => {
              setDrawing(false);
              setShape(area?.ring ?? corners(query.shape ?? ""));
            })}
          </>
        ) : (
          box && (
            <>
              {area?.ring && !tooBig ? (
                <a className={ui.button} href={inShape}>
                  {t(`Search in ${area.name}`, `${area.name} में खोजें`)}
                </a>
              ) : (
                <a className={`${ui.button} ${ui.quiet}`} href={`${searchHere}&box=${box}`}>
                  {t("Search this part of the map", "नक्शे के इस हिस्से में खोजें")}
                </a>
              )}
              {button(
                shape.length > 2 ? t("Change the shape", "आकार बदलें") : t("Draw an area", "हिस्सा बनाएँ"),
                () => {
                  if (shape.length < 3) setShape(squareIn(sides(box)));
                  // The outline of a tehsil has more corners than anybody can drag.
                  else if (shape.length > 24) setShape(simpler(shape, 16));
                  setDrawing(true);
                },
                false,
                "polygon",
              )}
            </>
          )
        )}
        {(query.box || query.shape) && <a href={searchHere}>{t("Remove the map area", "नक्शे की शर्त हटाएँ")}</a>}
      </div>
    </div>
  );
}
