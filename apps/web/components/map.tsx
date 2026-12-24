"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, Map as LibreMap, Marker, StyleSpecification } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import styles from "./map.module.css";

export type Spot = [longitude: number, latitude: number];
export interface MapPoint {
  id: string | null;
  at: Spot;
  label: string;
  href?: string;
}

/** Set for the build, so our own map server can take over. */
const STYLE_URL = process.env.MAP_STYLE!;
const EMPTY: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "ground", type: "background", paint: { "background-color": "#e6eedd" } }],
};

/**
 * The free map does not draw India's borders as the law requires, so border
 * lines are left out and the map cannot be moved out to where they would matter.
 */
async function loadStyle(): Promise<StyleSpecification> {
  try {
    const response = await fetch(STYLE_URL, { signal: AbortSignal.timeout(6000) });
    const style = (await response.json()) as StyleSpecification;
    return { ...style, layers: style.layers.filter((layer) => !/boundary|disputed|country/i.test(layer.id)) };
  } catch {
    return EMPTY;
  }
}

const shapeOf = (ring: Spot[]) => ({
  type: "Feature" as const,
  properties: {},
  geometry:
    ring.length > 2
      ? { type: "Polygon" as const, coordinates: [[...ring, ring[0]!]] }
      : { type: "LineString" as const, coordinates: ring.length ? ring : [[0, 0]] },
});

interface Props {
  lang: Language;
  center: Spot;
  zoom?: number;
  label: string;
  /** Places to show. A changed list replaces the old one. */
  points?: MapPoint[];
  shape?: Spot[];
  /** Called with the middle of the map when a pin is being placed. */
  onPin?: (at: Spot) => void;
  /** Called with each corner while a shape is being drawn. */
  onShape?: (ring: Spot[]) => void;
  onView?: (box: [number, number, number, number], zoom: number) => void;
  className?: string;
}

export function PlaceMap(props: Props) {
  const { lang, center, zoom = 14, label, points, shape, onPin, onShape, className } = props;
  const t = pick(lang);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const latest = useRef(props);
  latest.current = props;
  const [ready, setReady] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the map is made once and then moved
  useEffect(() => {
    let gone = false;
    (async () => {
      const [maplibre, style] = await Promise.all([import("maplibre-gl"), loadStyle()]);
      if (gone || !box.current) return;
      maplibre.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
      const made = new maplibre.Map({
        container: box.current,
        style,
        center,
        zoom,
        minZoom: 8,
        maxZoom: 19,
        maxBounds: [
          [66, 5],
          [99, 38],
        ],
        attributionControl: { compact: true },
        cooperativeGestures: !onPin && !onShape,
        dragRotate: false,
      });
      made.touchZoomRotate.disableRotation();
      made.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      made.on("load", () => {
        made.addSource("shape", { type: "geojson", data: shapeOf([]) });
        made.addLayer({
          id: "shape-fill",
          type: "fill",
          source: "shape",
          paint: { "fill-color": "#f2bb30", "fill-opacity": 0.35 },
        });
        made.addLayer({
          id: "shape-line",
          type: "line",
          source: "shape",
          paint: { "line-color": "#083f3b", "line-width": 3 },
        });
        setReady(true);
        const { onView: tell } = latest.current;
        if (tell) report(made, tell);
      });
      made.on("moveend", (event) => {
        const { onPin: pin, onView: tell } = latest.current;
        const at = made.getCenter();
        if (pin && (event as { originalEvent?: unknown }).originalEvent) pin([at.lng, at.lat]);
        if (tell) report(made, tell);
      });
      made.on("click", (event) => {
        const { onShape: draw, shape: ring = [] } = latest.current;
        draw?.([...ring, [event.lngLat.lng, event.lngLat.lat]]);
      });
      map.current = made;
    })();
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  const [lng, lat] = center;
  useEffect(() => {
    const at = map.current?.getCenter();
    if (at && (Math.abs(at.lng - lng) > 1e-6 || Math.abs(at.lat - lat) > 1e-6))
      map.current?.jumpTo({ center: [lng, lat] });
  }, [lng, lat]);

  useEffect(() => {
    if (ready) (map.current?.getSource("shape") as GeoJSONSource | undefined)?.setData(shapeOf(shape ?? []));
  }, [ready, shape]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const current = map.current;
    let gone = false;
    import("maplibre-gl").then((maplibre) => {
      if (gone) return;
      for (const marker of markers.current) marker.remove();
      markers.current = (points ?? []).map((point) => {
        const element = document.createElement(point.href ? "a" : "span");
        element.className = styles.marker!;
        element.textContent = point.label;
        if (element instanceof HTMLAnchorElement) element.href = point.href!;
        return new maplibre.Marker({ element, anchor: "bottom" }).setLngLat(point.at).addTo(current);
      });
    });
    return () => {
      gone = true;
    };
  }, [ready, points]);

  return (
    <div className={`${styles.frame} ${className ?? ""}`}>
      <section ref={box} className={styles.map} aria-label={label} />
      {onPin && (
        <svg className={styles.pin} viewBox="0 0 32 44" aria-hidden="true">
          <path
            d="M16 43C16 43 30 26 30 15.500A14 14 0 0 0 2 15.500C2 26 16 43 16 43Z"
            fill="#9c3d1f"
            stroke="#fff"
            strokeWidth="2"
          />
          <circle cx="16" cy="15.500" r="5" fill="#fff" />
        </svg>
      )}
      {!ready && <p className={styles.wait}>{t("Loading the map", "नक्शा लोड हो रहा है")}</p>}
    </div>
  );
}

function report(map: LibreMap, tell: NonNullable<Props["onView"]>) {
  const bounds = map.getBounds();
  const round = (value: number) => Math.round(value * 1e5) / 1e5;
  tell(
    [round(bounds.getWest()), round(bounds.getSouth()), round(bounds.getEast()), round(bounds.getNorth())],
    map.getZoom(),
  );
}
