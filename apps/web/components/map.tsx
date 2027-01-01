"use client";

import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { apart } from "@/lib/apart";
import { api } from "@/lib/api";
import { type Bounds, mapSupplier, project, type Spot, type SupplierMap } from "@/lib/map-supplier";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { Icon } from "./icon";
import type { IconName } from "./icon-names";
import styles from "./map.module.css";
import { MapPad } from "./map-pad";
import { ShapeEditor } from "./shape-editor";
import ui from "./ui.module.css";

export type { Spot };
export interface MapPoint {
  id: string | null;
  at: Spot;
  label: string;
  /** An address of this site. Any other is not followed. */
  href?: string;
  /** How many properties a group stands for. */
  count?: number;
  /** False for properties known only by their locality: zooming never separates them. */
  exact?: boolean;
  /** Stands out, because it is being looked at elsewhere on the page. */
  lit?: boolean;
}

/** Closer to India than this, so that little of its border is ever in view. */
const MIN_ZOOM = 8;
const MAX_ZOOM = 18;
/** For the program of the map, which is large for a weak line, and then for the first drawing. */
const LOAD_MS = 60_000;
const WAIT_MS = 15_000;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const inIndia = ([lng, lat]: Spot): Spot => [clamp(lng, 66, 99), clamp(lat, 5, 38)];

function ownAddress(href: string | undefined) {
  return href && new URL(href, location.origin).origin === location.origin ? href : undefined;
}

/** How many properties stand behind a point that is not one property. */
const countOf = (point: MapPoint) =>
  point.count ?? (point.id === null && /^\d+$/.test(point.label) ? Number(point.label) : undefined);

const splits = (point: MapPoint, zoom: number) => point.exact !== false && zoom < MAX_ZOOM;

interface Props {
  lang: Language;
  center: Spot;
  zoom?: number;
  label: string;
  /** Places to show. A changed list replaces the old one. */
  points?: MapPoint[];
  shape?: Spot[];
  /** The map moves until this part fills it. Each new list counts, also with the same numbers. */
  area?: Bounds;
  /** Called with the middle of the map when a pin is being placed. */
  onPin?: (at: Spot) => void;
  /** Called with each corner while a shape is being drawn. */
  onShape?: (ring: Spot[]) => void;
  /** The shape can be changed by hand. Called with each finished change. */
  onEdit?: (ring: Spot[]) => void;
  onView?: (box: [number, number, number, number], zoom: number, center: Spot) => void;
  className?: string;
  /** For a map that also has a large form. The words around a small one are left out. */
  large?: boolean;
  onLarge?: (large: boolean) => void;
}

export function PlaceMap(props: Props) {
  const {
    lang,
    center,
    zoom = 14,
    label,
    points,
    shape,
    area,
    onPin,
    onShape,
    onEdit,
    className,
    large,
    onLarge,
  } = props;
  const t = pick(lang);
  const box = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const map = useRef<SupplierMap | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [state, setState] = useState<"loading" | "ready" | "none" | "failed">("loading");
  const [level, setLevel] = useState(zoom);
  const ready = state === "ready";
  /** While it slides, only the end is told. */
  const sliding = useRef(false);
  const watchers = useRef(new Set<() => void>());
  const follow = useCallback((run: () => void) => {
    watchers.current.add(run);
    return () => {
      watchers.current.delete(run);
    };
  }, []);
  const view = useCallback(() => map.current?.view(), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the map is made once and then moved
  useEffect(() => {
    const supplier = mapSupplier();
    if (!supplier) return setState("none");
    let gone = false;
    let made: SupplierMap | undefined;
    const holder = document.createElement("div");
    holder.className = styles.map!;
    box.current!.append(holder);
    const fail = () => {
      if (!gone) setState("failed");
    };
    let timer = setTimeout(fail, LOAD_MS);
    const report = () => {
      const view = made!.view();
      setLevel(view.zoom);
      const round = (value: number) => Math.round(value * 1e5) / 1e5;
      latest.current.onView?.(view.bounds.map(round) as [number, number, number, number], view.zoom, view.center);
    };
    // Counted for the budget of a paid map. If the count does not answer, the map opens.
    const counted =
      process.env.MAP_SUPPLIER === "own"
        ? { open: true }
        : api<{ open: boolean }>("/map-loads", { method: "POST" }).catch(() => ({ open: true }));
    const { clientWidth: width, clientHeight: height } = holder;
    Promise.all([supplier({ center: latest.current.center, zoom, width, height }), counted])
      .then(([create, { open }]) => {
        if (gone) return;
        if (!open) {
          clearTimeout(timer);
          return setState("none");
        }
        clearTimeout(timer);
        timer = setTimeout(fail, WAIT_MS);
        made = create(holder, {
          center: latest.current.center,
          zoom,
          minZoom: MIN_ZOOM,
          maxZoom: MAX_ZOOM,
          cooperative: !onPin && !onShape,
          ready: () => {
            clearTimeout(timer);
            if (gone) return;
            map.current = made!;
            setState("ready");
            report();
          },
          moved: (byPerson) => {
            if (!map.current || sliding.current) return;
            if (byPerson) latest.current.onPin?.(map.current.view().center);
            report();
          },
          moving: () => {
            for (const run of watchers.current) run();
          },
          clicked: (at) => {
            const { onShape: draw, shape: ring = [] } = latest.current;
            draw?.([...ring, at]);
          },
        });
      })
      .catch(fail);
    return () => {
      gone = true;
      clearTimeout(timer);
      map.current = null;
      made?.remove();
      holder.remove();
    };
  }, []);

  const editing = Boolean(onEdit && shape && shape.length > 2);
  const [lng, lat] = center;
  // Also once the map is ready, for a place that changed while it loaded.
  useEffect(() => {
    if (!ready) return;
    const view = map.current?.view();
    if (view && (Math.abs(view.center[0] - lng) > 1e-6 || Math.abs(view.center[1] - lat) > 1e-6))
      map.current?.move([lng, lat], view.zoom);
  }, [ready, lng, lat]);

  useEffect(() => {
    if (!ready || !area) return;
    const [left, bottom] = project([area[0], area[1]], 0);
    const [right, top] = project([area[2], area[3]], 0);
    const { clientWidth, clientHeight } = box.current!;
    // A little ground stays around it.
    const zoom = Math.log2(0.9 * Math.min(clientWidth / (right - left), clientHeight / (bottom - top)));
    map.current?.move([(area[0] + area[2]) / 2, (area[1] + area[3]) / 2], clamp(zoom, MIN_ZOOM, MAX_ZOOM));
  }, [ready, area]);

  useEffect(() => {
    if (ready) map.current?.shape(editing ? [] : (shape ?? []));
  }, [ready, shape, editing]);

  // A map with a screen of its own takes the wheel and one finger, and shows more than before.
  useEffect(() => {
    if (!ready || !onLarge) return;
    map.current?.free?.(Boolean(large));
    const timer = setTimeout(() => {
      const view = map.current?.view();
      if (view) map.current?.move(view.center, view.zoom);
    }, 80);
    return () => clearTimeout(timer);
  }, [ready, large, onLarge]);

  /** A move asked for with a key or a button, which also moves a pin that is being placed. */
  const move = (at: Spot, next: number) => {
    const to = inIndia(at);
    map.current?.move(to, clamp(next, MIN_ZOOM, MAX_ZOOM));
    latest.current.onPin?.(to);
  };
  const zoomBy = (steps: number) => {
    const view = map.current?.view();
    if (view) move(view.center, Math.round(view.zoom) + steps);
  };
  /** A pin and a corner need small steps. */
  const pan = (east: number, north: number, long = false) => {
    const view = map.current?.view();
    if (!view) return;
    const [west, south, right, top] = view.bounds;
    const step = (onPin || onShape ? 0.05 : 0.25) * (long ? 5 : 1);
    move([view.center[0] + east * step * (right - west), view.center[1] + north * step * (top - south)], view.zoom);
  };
  const corner = () => {
    const view = map.current?.view();
    if (view) onShape?.([...(shape ?? []), view.center]);
  };
  const openGroup = (point: MapPoint) => {
    surface.current?.focus();
    const view = map.current?.view();
    if (view) map.current?.move(point.at, Math.min(MAX_ZOOM, Math.round(view.zoom) + 2));
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: the pins change only with the places and the zoom
  useEffect(() => {
    if (!ready) return;
    const pins = (points ?? []).map((point) => {
      const href = ownAddress(point.href);
      const count = countOf(point);
      const group = !href && count !== undefined && splits(point, level);
      const element = document.createElement(href ? "a" : group ? "button" : "span");
      element.className = styles.marker!;
      element.textContent = point.label;
      if (point.id) element.dataset.pin = point.id;
      if (point.lit) element.dataset.lit = "";
      if (element instanceof HTMLAnchorElement) element.href = href!;
      if (element instanceof HTMLButtonElement) {
        element.type = "button";
        element.setAttribute("aria-label", t(`${count} properties: zoom in`, `${count} संपत्तियाँ: पास से देखें`));
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          openGroup(point);
        });
      }
      return { at: point.at, element };
    });
    map.current?.pins(pins);
    const moves = apart(
      pins.map(({ at, element }) => {
        const [x, y] = project(at, level);
        // A supplier may put the element on the page later, and then its size is a guess.
        return {
          x,
          y,
          width: element.offsetWidth || 32 + element.textContent!.length * 9,
          height: element.offsetHeight || 34,
        };
      }),
    );
    // Not "transform", which the suppliers use to place the element.
    for (const [index, { element }] of pins.entries()) element.style.translate = `0 ${moves[index]}px`;
  }, [ready, points, level, lang]);

  const keys = (event: KeyboardEvent) => {
    if (!ready || event.ctrlKey || event.metaKey || event.altKey) return;
    const onControl = (event.target as Element).closest("a, button");
    const arrows: Record<string, [number, number]> = {
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    };
    const arrow = arrows[event.key];
    if (arrow) pan(...arrow, event.shiftKey);
    else if (event.key === "+" || event.key === "=") zoomBy(1);
    else if (event.key === "-") zoomBy(-1);
    else if (onShape && !onControl && (event.key === "Enter" || event.key === " ")) corner();
    else if (onShape && event.key === "Backspace") onShape((shape ?? []).slice(0, -1));
    else return;
    // The supplier's own keys must not move the map a second time.
    event.preventDefault();
    event.stopPropagation();
  };

  const button = (name: string, run: () => void, icon: IconName) => (
    <button type="button" aria-label={name} onClick={run}>
      <Icon name={icon} />
    </button>
  );
  const off = state === "none" || state === "failed";
  const bare = Boolean(onLarge) && !large;
  const listed = (bare ? [] : (points ?? [])).filter(
    (point) => !point.lit && (point.href || countOf(point) !== undefined),
  );

  return (
    <div className={`${styles.whole} ${className ?? ""}`}>
      <div className={styles.frame} hidden={off} data-editing={editing ? "" : undefined}>
        <div
          ref={surface}
          className={styles.map}
          role="application"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the map is moved with keys
          tabIndex={0}
          aria-label={label}
          onKeyDownCapture={keys}
        >
          <div ref={box} className={styles.map} />
        </div>
        {onPin && (
          <svg className={styles.pin} viewBox="0 0 32 44" aria-hidden="true">
            <path
              d="M16 43C16 43 30 26 30 15.500A14 14 0 0 0 2 15.500C2 26 16 43 16 43Z"
              fill="#7d1538"
              stroke="#fff"
              strokeWidth="2"
            />
            <circle cx="16" cy="15.500" r="5" fill="#fff" />
          </svg>
        )}
        {onShape && <span className={styles.cross} aria-hidden="true" />}
        {ready && editing && <ShapeEditor lang={lang} ring={shape!} view={view} follow={follow} onChange={onEdit!} />}
        {onLarge && (
          <button type="button" className={styles.large} aria-expanded={Boolean(large)} onClick={() => onLarge(!large)}>
            <Icon name={large ? "x" : "arrows-out"} />
            {large ? t("Close", "बंद करें") : t("Large map", "बड़ा नक्शा")}
          </button>
        )}
        {state === "loading" && <p className={styles.wait}>{t("Loading the map", "नक्शा लोड हो रहा है")}</p>}
        {ready && (
          <div className={styles.keys}>
            <MapPad
              lang={lang}
              fine={Boolean(onPin || onShape)}
              onStep={pan}
              onSlide={(right, down) => {
                sliding.current = true;
                map.current?.slide(right, down);
              }}
              onRest={() => {
                sliding.current = false;
                const view = map.current?.view();
                if (view) move(view.center, view.zoom);
              }}
            />
            <div className={styles.zoom}>
              {button(t("Zoom in", "पास से देखें"), () => zoomBy(1), "plus")}
              {button(t("Zoom out", "दूर से देखें"), () => zoomBy(-1), "minus")}
            </div>
          </div>
        )}
      </div>
      {off && (
        <p className={styles.off} role="status">
          {state === "failed"
            ? t("The map could not be loaded.", "नक्शा लोड नहीं हो सका।")
            : t("The map is not available now.", "नक्शा अभी उपलब्ध नहीं है।")}
          {onPin &&
            t(
              " Type the latitude and longitude, or use your location.",
              " अक्षांश और देशांतर लिखें, या अपनी जगह का उपयोग करें।",
            )}
        </p>
      )}
      {ready && (
        <>
          {onShape && (
            <div>
              <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={corner}>
                {t("Add a corner at the middle", "बीच में कोना लगाएँ")}
              </button>
            </div>
          )}
          <p className={onLarge ? ui.hidden : ui.help}>
            {onShape
              ? t(
                  "Keys: arrows move, plus and minus zoom, Enter adds a corner, Backspace removes it.",
                  "कुंजियाँ: तीर से खिसकाएँ, + और - से पास या दूर, Enter से कोना लगाएँ, Backspace से हटाएँ।",
                )
              : t("Keys: arrows move, plus and minus zoom.", "कुंजियाँ: तीर से खिसकाएँ, + और - से पास या दूर।")}
          </p>
        </>
      )}
      {listed.length > 0 && (
        <details>
          <summary>
            {t("Places on the map", "नक्शे पर जगहें")} ({listed.length})
          </summary>
          <ul className={styles.list}>
            {listed.map((point) => {
              const href = ownAddress(point.href);
              const count = countOf(point);
              const text =
                count === undefined ? point.label : t(`${count} properties together`, `${count} संपत्तियाँ एक साथ`);
              return (
                <li key={`${point.id}:${point.at.join()}:${point.label}`}>
                  {href ? (
                    <a href={href}>{text}</a>
                  ) : ready && splits(point, level) ? (
                    <button type="button" className={`${ui.button} ${ui.quiet}`} onClick={() => openGroup(point)}>
                      {text}: {t("zoom in", "पास से देखें")}
                    </button>
                  ) : (
                    text
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
