import { layers, namedFlavor } from "@protomaps/basemaps";
import type { Feature, FeatureCollection } from "geojson";
import { addProtocol, type GeoJSONSource, Map as LibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import { Protocol } from "pmtiles";
import type { Land } from "./map-files";
import { type Bounds, type MapOptions, outside, SHADE, type Spot, type SupplierMap } from "./map-supplier";
import { isBlack } from "./theme";

/**
 * Our own map of India, from files that deploy/map.sh gets each month. OpenStreetMap draws the streets and names. It
 * does not draw India's border as the government does, so its borders and the names of its regions are left out, and
 * the lines come from the outlines of the Survey of India.
 */

const SQUARE = 3;
/** The most names that one answer holds (apps/server/src/modules/places.ts). */
const MOST_NAMES = 200;
const COLOURS = {
  ...namedFlavor("light"),
  background: "#f3ebe8",
  earth: "#f6f0ec",
  buildings: "#e6d9d4",
  park_a: "#dbe9d6",
  park_b: "#cfe3c9",
  wood_a: "#dde9d6",
  wood_b: "#cfe0c7",
  scrub_a: "#e4ecdc",
  scrub_b: "#dae6d1",
  water: "#b7d9e6",
  minor_a: "#ffffff",
  other: "#ffffff",
  minor_casing: "#e4d8d4",
  major: "#ffe9c9",
  major_casing_early: "#ecd2a8",
  major_casing_late: "#ecd2a8",
  highway: "#ffd49a",
  highway_casing_early: "#e8b56c",
  highway_casing_late: "#e8b56c",
  city_label: "#3a1a26",
  city_label_halo: "#ffffff",
  subplace_label: "#6d4a57",
  subplace_label_halo: "#ffffff",
};
const BLACK: typeof COLOURS = {
  ...namedFlavor("black"),
  background: "#000000",
  earth: "#070506",
  buildings: "#151012",
  park_a: "#0b150d",
  park_b: "#0d1a10",
  wood_a: "#0b150d",
  wood_b: "#0d1a10",
  scrub_a: "#0a120b",
  scrub_b: "#0c160d",
  water: "#0a1c26",
  minor_a: "#2b2326",
  other: "#241d20",
  minor_casing: "#070506",
  major: "#43352a",
  major_casing_early: "#070506",
  major_casing_late: "#070506",
  highway: "#6a4a22",
  highway_casing_early: "#070506",
  highway_casing_late: "#070506",
  city_label: "#f5eff1",
  city_label_halo: "#000000",
  subplace_label: "#c9b8be",
  subplace_label_halo: "#000000",
};

/** The supplier counts zoom for tiles of 512 pixels, this site for tiles of 256. */
const OFFSET = 1;

type Shapes = FeatureCollection;
const nothing: Shapes = { type: "FeatureCollection", features: [] };

/** A phone with little memory or few cores draws fewer points and does not fade, so that it follows the finger. */
const isWeak = () =>
  ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4;

let protocol: Protocol | undefined;
let lettersHere = false;

export function ownMap(folder: string, land: Land, box: HTMLElement, options: MapOptions): SupplierMap {
  if (!protocol) {
    protocol = new Protocol();
    setWorkerUrl(land.worker);
    addProtocol("pmtiles", protocol.tile);
  }
  protocol.add(land.archive);
  const lang = document.documentElement.lang.slice(0, 2);
  const weak = isWeak();
  const black = isBlack();
  const drawn = layers("land", black ? BLACK : COLOURS, { lang }).filter(
    ({ id }) => !/^(boundaries|places_(region|country))/.test(id),
  );
  // A tile shows nothing until the letters of all its names are here. On a slow line the streets come first.
  const words = drawn.filter(({ type }) => type === "symbol");
  const ground = drawn.filter(({ type }) => type !== "symbol");
  const ownNames = {
    id: "own-names",
    type: "symbol" as const,
    source: "names",
    layout: {
      "text-field": ["get", "name"] as never,
      "text-font": [lang === "hi" ? "Noto Sans Devanagari Regular v1" : "Noto Sans Medium"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 10, 13, 15, 17] as never,
      "text-max-width": 7,
    },
    paint: {
      "text-color": black ? "#f5eff1" : "#3a1a26",
      "text-halo-color": black ? "#000000" : "#ffffff",
      "text-halo-width": 1.6,
    },
  };
  const wordsAtOnce = lettersHere;
  const map = new LibreMap({
    pixelRatio: Math.min(devicePixelRatio, weak ? 2 : 3),
    fadeDuration: weak ? 0 : 300,
    // The map is only of India, and its tiles do not grow old while somebody looks at them.
    renderWorldCopies: false,
    refreshExpiredTiles: false,
    container: box,
    center: options.center,
    zoom: options.zoom - OFFSET,
    minZoom: options.minZoom - OFFSET,
    maxZoom: options.maxZoom - OFFSET,
    cooperativeGestures: options.cooperative,
    keyboard: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    attributionControl: { compact: false },
    style: {
      version: 8,
      glyphs: `${folder}/fonts/{fontstack}/{range}.pbf`,
      sprite: `${folder}/sprites/light`,
      sources: {
        land: {
          type: "vector",
          url: `pmtiles://${land.archive.source.getKey()}`,
          attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>',
        },
        lines: { type: "geojson", data: nothing, attribution: "Borders: Survey of India" },
        names: { type: "geojson", data: nothing },
        ring: { type: "geojson", data: nothing },
      },
      layers: [
        ...ground,
        ...(wordsAtOnce ? words : []),
        {
          id: "line-state",
          type: "line",
          source: "lines",
          filter: ["==", ["get", "kind"], "state"],
          paint: { "line-color": black ? "#7d6c72" : "#a58a94", "line-width": 1.2, "line-dasharray": [3, 2] },
        },
        {
          id: "line-india",
          type: "line",
          source: "lines",
          filter: ["==", ["get", "kind"], "india"],
          paint: { "line-color": black ? "#a3949a" : "#6b4a57", "line-width": 2 },
        },
        ...(wordsAtOnce ? [ownNames] : []),
        {
          id: "ring-area",
          type: "fill",
          source: "ring",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: { "fill-color": SHADE.color, "fill-opacity": SHADE.opacity, "fill-antialias": false },
        },
        {
          id: "ring-line",
          type: "line",
          source: "ring",
          filter: ["==", ["geometry-type"], "LineString"],
          paint: { "line-color": black ? "#ff8fb0" : "#7d1538", "line-width": 3 },
        },
      ],
    },
  });
  map.touchZoomRotate.disableRotation();
  // The box around it has the focus and the keys.
  map.getCanvas().tabIndex = -1;
  map.getCanvas().dataset.map = "own";

  const squares = new Map<string, Feature[]>();
  const loadLines = async () => {
    const bounds = map.getBounds();
    const wanted: string[] = [];
    for (let x = Math.floor(bounds.getWest() / SQUARE); x <= Math.floor(bounds.getEast() / SQUARE); x++) {
      for (let y = Math.floor(bounds.getSouth() / SQUARE); y <= Math.floor(bounds.getNorth() / SQUARE); y++) {
        if (!squares.has(`${x}_${y}`)) wanted.push(`${x}_${y}`);
      }
    }
    if (!wanted.length) return;
    for (const name of wanted) squares.set(name, []);
    await Promise.all(
      wanted.map(async (name) => {
        const reply = await fetch(`${folder}/lines/${name}.json`).catch(() => null);
        if (reply?.ok) squares.set(name, ((await reply.json()) as Shapes).features);
        // Most squares of the sea have no lines. One that did not answer is asked for again.
        else if (reply?.status !== 404) squares.delete(name);
      }),
    );
    void map.getSource<GeoJSONSource>("lines")?.setData({ ...nothing, features: [...squares.values()].flat() });
  };

  // Names of colonies that this site knows, which OpenStreetMap may not have.
  const names = new Map<string, Feature>();
  let asked: AbortController | undefined;
  /** Where all names are known, so that a small step asks for nothing. */
  let covered: Bounds | undefined;
  const loadNames = async () => {
    if (map.getZoom() < 10) return;
    const [[west, south], [east, north]] = map.getBounds().toArray();
    if (covered && west >= covered[0] && south >= covered[1] && east <= covered[2] && north <= covered[3]) return;
    asked?.abort();
    asked = new AbortController();
    const [aside, above] = [(east - west) / 2, (north - south) / 2];
    const around: Bounds = [west - aside, south - above, east + aside, north + above];
    const reply = await fetch(`/v1/map-names?box=${around.map((value) => value.toFixed(3)).join(",")}`, {
      signal: asked.signal,
    });
    if (!reply.ok) return;
    const { items } = (await reply.json()) as {
      items: { id: string; nameEn: string; nameHi: string | null; longitude: number; latitude: number }[];
    };
    // A full answer may have left some out.
    covered = items.length < MOST_NAMES ? around : undefined;
    for (const item of items) {
      names.set(item.id, {
        type: "Feature",
        properties: { name: (lang === "hi" && item.nameHi) || item.nameEn, en: item.nameEn },
        geometry: { type: "Point", coordinates: [item.longitude, item.latitude] },
      });
    }
    void map.getSource<GeoJSONSource>("names")?.setData({ ...nothing, features: [...names.values()] });
    hideDoubles();
  };
  const placeLayers = new Map<string, unknown>();
  /** The same name is not written twice. */
  const hideDoubles = () => {
    const known = [...names.values()].map((feature) => feature.properties!.en as string);
    for (const [layer, filter] of placeLayers) {
      // The style is written in the older form of filters, which does not mix with the newer one.
      map.setFilter(layer, ["all", filter, ["!in", "name", ...known], ["!in", "name:en", ...known]] as never);
    }
  };
  const settled = () => {
    // Without these the map still shows its streets.
    loadLines().catch(() => {});
    loadNames().catch(() => {});
  };
  let gone = false;
  const written = () => {
    for (const layer of ["places_locality", "places_subplace"]) {
      const filter = map.getFilter(layer);
      if (filter) placeLayers.set(layer, filter);
    }
    if (names.size) hideDoubles();
  };
  // The pins need only the ground to stand on. The tiles come in below them.
  map.once("style.load", () => {
    if (wordsAtOnce) written();
    else {
      void land.letters().then(() => {
        lettersHere = true;
        if (gone) return;
        for (const layer of words) map.addLayer(layer, "line-state");
        map.addLayer(ownNames, "ring-area");
        written();
      });
    }
    settled();
    map.on("moveend", settled);
    options.ready();
  });
  map.on("move", options.moving);
  map.on("moveend", (event) => options.moved(Boolean(event.originalEvent)));
  map.on("click", (event) => options.clicked([event.lngLat.lng, event.lngLat.lat]));
  let pins: Marker[] = [];

  return {
    view: () => {
      const [center, bounds] = [map.getCenter(), map.getBounds()];
      return {
        center: [center.lng, center.lat],
        zoom: map.getZoom() + OFFSET,
        bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
      };
    },
    move: (center, zoom) => {
      map.easeTo({ center, zoom: zoom - OFFSET, duration: 260 });
    },
    slide: (right, down) => {
      map.panBy([right, down], { duration: 0 });
    },
    free: (on) => {
      if (options.cooperative) map.cooperativeGestures[on ? "disable" : "enable"]();
    },
    pins: (list) => {
      for (const pin of pins) pin.remove();
      pins = list.map(({ at, element }) => {
        // The marker writes a name and a place on its element, and ours has both already.
        const holder = document.createElement("div");
        holder.style.cssText = "width:0;height:0";
        element.style.position = "absolute";
        element.style.transform = "translate(-50%, -100%)";
        holder.append(element);
        const pin = new Marker({ element: holder }).setLngLat(at).addTo(map);
        holder.removeAttribute("aria-label");
        holder.removeAttribute("role");
        return pin;
      });
    },
    shape: (ring) => {
      const closed: Spot[] = ring.length > 2 ? [...ring, ring[0]!] : ring;
      void map.getSource<GeoJSONSource>("ring")?.setData({
        type: "FeatureCollection",
        features:
          ring.length < 2
            ? []
            : [
                { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: closed } },
                ...(ring.length > 2
                  ? [
                      {
                        type: "Feature" as const,
                        properties: {},
                        geometry: {
                          type: "Polygon" as const,
                          coordinates: outside(ring).map((line) => [...line, line[0]!]),
                        },
                      },
                    ]
                  : []),
              ],
      });
    },
    remove: () => {
      gone = true;
      asked?.abort();
      map.remove();
    },
  };
}
