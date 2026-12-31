/**
 * The only file that speaks to the map suppliers. Each is one function with
 * the shape of MapSupplier.
 */

export type Spot = [longitude: number, latitude: number];
export type Bounds = [west: number, south: number, east: number, north: number];

export interface SupplierMap {
  /** Moves what is seen by so many pixels at once, for a movement that is made of frames. */
  slide: (right: number, down: number) => void;
  /** Whether the wheel and one finger move the map, for one that fills the screen. */
  free?: (on: boolean) => void;
  view: () => { center: Spot; zoom: number; bounds: Bounds };
  /** Ends with `moved(false)`. */
  move: (center: Spot, zoom: number) => void;
  /** Each element is shown at its place. A new list replaces the old one. */
  pins: (list: { at: Spot; element: HTMLElement }[]) => void;
  shape: (ring: Spot[]) => void;
  remove: () => void;
}

export interface MapOptions {
  center: Spot;
  zoom: number;
  minZoom: number;
  maxZoom: number;
  /** Scrolling the page must not zoom a map that is only looked at. */
  cooperative: boolean;
  ready: () => void;
  moved: (byPerson: boolean) => void;
  /** Also while the map is still on its way, for what is drawn over it. */
  moving: () => void;
  clicked: (at: Spot) => void;
}

/** Where a map is going to open, and how large it is in pixels. */
export interface Start {
  center: Spot;
  zoom: number;
  width: number;
  height: number;
}

/** Loads the supplier's code, then makes maps in a box. */
export type MapSupplier = (start?: Start) => Promise<(box: HTMLElement, options: MapOptions) => SupplierMap>;

/**
 * Without a key there is no map, except on the developer's own computer: our own one from .data/map, or a drawn
 * stand-in. For our own map the key is the address of its folder.
 */
export function mapSupplier(): MapSupplier | null {
  const name = process.env.MAP_SUPPLIER;
  const key = process.env.MAP_KEY;
  if (process.env.MAP_SUPPLIER === "own" && key) return own(key);
  if (name && key) return name === "mappls" ? mappls(key) : name === "google" ? google(key) : null;
  if (location.hostname !== "localhost") return null;
  return import.meta.env.DEV ? own("/offline-map", standIn) : standIn;
}

/** A search box of a few metres, which lists what is shown at one point. */
export function boxAround([lng, lat]: Spot): string {
  return [lng - 0.0001, lat - 0.0001, lng + 0.0001, lat + 0.0001].map((value) => value.toFixed(5)).join(",");
}

/** The shade over all that lies outside a shape, so that the map inside stays as it is. */
export const SHADE = { color: "#451022", opacity: 0.32 };

/** The ground around a shape: far more than a map ever shows, with the shape as a hole. */
export function outside(ring: Spot[]): Spot[][] {
  const all: Spot[] = [
    [55, -5],
    [110, -5],
    [110, 48],
    [55, 48],
  ];
  const turn = ring.reduce((sum, [x, y], at) => {
    const [nextX, nextY] = ring[(at + 1) % ring.length]!;
    return sum + x * nextY - nextX * y;
  }, 0);
  // Google takes a ring for a hole only when it runs the other way round.
  return [all, turn > 0 ? ring.toReversed() : ring];
}

// Mappls Web Maps SDK 3.0, written from its public documentation and not yet tried with a key.

interface MapplsMap {
  addListener: (
    name: string,
    run: (event?: { lngLat?: { lng: number; lat: number }; originalEvent?: unknown }) => void,
  ) => void;
  getCenter: () => { lat: number; lng: number };
  getZoom: () => number;
  getBounds: () => { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number };
  setCenter: (at: { lat: number; lng: number }) => void;
  setZoom: (zoom: number) => void;
  remove?: () => void;
}

interface Mappls {
  Map: new (box: HTMLElement, options: object) => MapplsMap;
  Marker: new (options: object) => unknown;
  Polygon: new (options: object) => unknown;
  Polyline: new (options: object) => unknown;
  remove: (options: { map: MapplsMap; layer: unknown }) => void;
}

let loading: Promise<unknown> | undefined;

/** Runs the supplier's script once. `found` gives what it left in the window. With `called` the script calls that name when it is ready. */
function load<T>(src: string, found: () => T | undefined, called?: string): Promise<T> {
  loading ??= new Promise<T>((done, fail) => {
    const script = document.createElement("script");
    const stop = () => {
      script.remove();
      loading = undefined;
      fail(new Error("The map supplier did not answer"));
    };
    script.src = src;
    script.onerror = stop;
    const start = () => {
      const sdk = found();
      if (sdk) done(sdk);
      else stop();
    };
    if (called) Object.assign(window, { [called]: start });
    else script.onload = start;
    document.head.append(script);
  });
  return loading as Promise<T>;
}

const point = ([lng, lat]: Spot) => ({ lat, lng });

function mappls(key: string): MapSupplier {
  return async () => {
    const sdk = await load(
      `https://sdk.mappls.com/map/sdk/web?v=3.0&access_token=${encodeURIComponent(key)}`,
      () => (window as unknown as { mappls?: Mappls }).mappls,
    );
    return (box, options) => {
      const map = new sdk.Map(box, {
        center: point(options.center),
        zoom: options.zoom,
        minZoom: options.minZoom,
        maxZoom: options.maxZoom,
        scrollZoom: !options.cooperative,
        keyboard: false,
        zoomControl: false,
        rotateControl: false,
        scaleControl: false,
        fullscreenControl: false,
        traffic: false,
        clickableIcons: false,
      });
      let pins: unknown[] = [];
      let drawn: unknown;
      const take = (layer: unknown) => sdk.remove({ map, layer });
      map.addListener("load", () => options.ready());
      map.addListener("moveend", (event) => options.moved(Boolean(event?.originalEvent)));
      map.addListener("dragend", () => options.moved(true));
      map.addListener("move", () => options.moving());
      map.addListener("click", (event) => {
        if (event?.lngLat) options.clicked([event.lngLat.lng, event.lngLat.lat]);
      });
      return {
        view: () => {
          const at = map.getCenter();
          const bounds = map.getBounds();
          return {
            center: [at.lng, at.lat],
            zoom: map.getZoom(),
            bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
          };
        },
        move: (center, zoom) => {
          map.setZoom(zoom);
          map.setCenter(point(center));
        },
        slide: (right, down) => {
          const { lng, lat } = map.getCenter();
          const [x, y] = project([lng, lat], map.getZoom());
          map.setCenter(point(unproject(x + right, y + down, map.getZoom())));
        },
        pins: (list) => {
          pins.forEach(take);
          pins = list.map((pin) => new sdk.Marker({ map, position: point(pin.at), html: pin.element }));
        },
        shape: (ring) => {
          if (drawn) take(drawn);
          drawn = undefined;
          if (ring.length < 2) return;
          const look = { map, strokeColor: "#7d1538", strokeWeight: 3 };
          drawn =
            ring.length > 2
              ? new sdk.Polygon({ ...look, paths: ring.map(point), fillOpacity: 0 })
              : new sdk.Polyline({ ...look, path: ring.map(point) });
        },
        remove: () => map.remove?.(),
      };
    };
  };
}

// Google Maps JavaScript API, written from its public documentation and not yet tried with a key.

type GooglePoint = { lat: () => number; lng: () => number };
interface GoogleMap {
  panBy: (right: number, down: number) => void;
  addListener: (name: string, run: (event?: { latLng?: GooglePoint }) => void) => void;
  getCenter: () => GooglePoint;
  getZoom: () => number;
  getBounds: () => { getSouthWest: () => GooglePoint; getNorthEast: () => GooglePoint };
  setOptions: (options: object) => void;
}
interface GoogleLayer {
  setMap: (map: GoogleMap | null) => void;
}
interface Google {
  Map: new (box: HTMLElement, options: object) => GoogleMap;
  LatLng: new (at: { lat: number; lng: number }) => GooglePoint;
  Polygon: new (options: object) => GoogleLayer;
  Polyline: new (options: object) => GoogleLayer;
  OverlayView: new () => GoogleLayer & {
    getPanes: () => { overlayMouseTarget: HTMLElement };
    getProjection: () => { fromLatLngToDivPixel: (at: GooglePoint) => { x: number; y: number } };
  };
  event: { clearInstanceListeners: (map: GoogleMap) => void };
}

/** Our own element on the map. Google's own marker for that needs a style made in its console. */
function overlay(sdk: Google, at: GooglePoint, element: HTMLElement): GoogleLayer {
  return new (class extends sdk.OverlayView {
    onAdd() {
      element.style.position = "absolute";
      element.style.transform = "translate(-50%, -100%)";
      this.getPanes().overlayMouseTarget.append(element);
    }
    draw() {
      const { x, y } = this.getProjection().fromLatLngToDivPixel(at);
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
    }
    onRemove() {
      element.remove();
    }
  })();
}

function google(key: string): MapSupplier {
  return async () => {
    // The region decides which border is drawn.
    const query = new URLSearchParams({
      key,
      v: "quarterly",
      loading: "async",
      region: "IN",
      language: document.documentElement.lang,
      auth_referrer_policy: "origin",
      callback: "mapLoaded",
    });
    const sdk = await load(
      `https://maps.googleapis.com/maps/api/js?${query}`,
      () => (window as unknown as { google?: { maps: Google } }).google?.maps,
      "mapLoaded",
    );
    return (box, options) => {
      const map = new sdk.Map(box, {
        center: point(options.center),
        zoom: options.zoom,
        minZoom: options.minZoom,
        maxZoom: options.maxZoom,
        gestureHandling: options.cooperative ? "cooperative" : "greedy",
        disableDefaultUI: true,
        keyboardShortcuts: false,
        clickableIcons: false,
      });
      let pins: GoogleLayer[] = [];
      let drawn: GoogleLayer | undefined;
      let started = false;
      // "idle" follows every movement, also ours and a box that changed its size.
      let ours = false;
      let last = options.center;
      const center = (): Spot => [map.getCenter().lng(), map.getCenter().lat()];
      map.addListener("idle", () => {
        const now = center();
        const byPerson = started && !ours && (now[0] !== last[0] || now[1] !== last[1]);
        ours = false;
        last = now;
        if (started) return options.moved(byPerson);
        started = true;
        options.ready();
      });
      map.addListener("bounds_changed", () => options.moving());
      map.addListener("click", (event) => {
        if (event?.latLng) options.clicked([event.latLng.lng(), event.latLng.lat()]);
      });
      const clear = () => {
        for (const pin of pins) pin.setMap(null);
      };
      return {
        view: () => {
          const [southWest, northEast] = [map.getBounds().getSouthWest(), map.getBounds().getNorthEast()];
          return {
            center: center(),
            zoom: map.getZoom(),
            bounds: [southWest.lng(), southWest.lat(), northEast.lng(), northEast.lat()],
          };
        },
        move: (to, zoom) => {
          ours = true;
          map.setOptions({ center: point(to), zoom });
        },
        slide: (right, down) => map.panBy(right, down),
        pins: (list) => {
          clear();
          pins = list.map((pin) => overlay(sdk, new sdk.LatLng(point(pin.at)), pin.element));
          for (const pin of pins) pin.setMap(map);
        },
        shape: (ring) => {
          drawn?.setMap(null);
          drawn = undefined;
          if (ring.length < 2) return;
          // The next corner may lie inside what is drawn, so the press must reach the map.
          const look = { map, strokeColor: "#7d1538", strokeWeight: 3, clickable: false };
          drawn =
            ring.length > 2
              ? new sdk.Polygon({
                  ...look,
                  paths: outside(ring).map((line) => line.map(point)),
                  fillColor: SHADE.color,
                  fillOpacity: SHADE.opacity,
                })
              : new sdk.Polyline({ ...look, path: ring.map(point) });
        },
        remove: () => {
          clear();
          sdk.event.clearInstanceListeners(map);
        },
      };
    };
  };
}

/** Left out of a build that has another supplier. */
function own(folder: string, otherwise?: MapSupplier): MapSupplier {
  return async (start) => {
    if (!import.meta.env.DEV && process.env.MAP_SUPPLIER !== "own") throw new Error("This build has no map of its own");
    const address = new URL(folder, location.origin).href;
    const [land, { ownMap }] = await Promise.all([
      import("./map-files").then(({ openLand }) => openLand(address, start)),
      import("./own-map"),
    ]);
    if (land) return (box, options) => ownMap(address, land, box, options);
    if (otherwise) return otherwise();
    throw new Error("The map is not there");
  };
}

// The stand-in: a plain grid with no streets, names or borders.

const size = (zoom: number) => 256 * 2 ** zoom;

/** A place in pixels of the whole world, 256 of them at zoom 0. */
export function project([lng, lat]: Spot, zoom: number): [number, number] {
  const y = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return [((lng + 180) / 360) * size(zoom), ((1 - y / Math.PI) / 2) * size(zoom)];
}

export function unproject(x: number, y: number, zoom: number): Spot {
  const turn = (1 - (2 * y) / size(zoom)) * Math.PI;
  return [(x / size(zoom)) * 360 - 180, (Math.atan(Math.sinh(turn)) * 180) / Math.PI];
}

/** Browser tests set `window.mapFault` to see what a supplier that fails looks like. */
const fault = () => (window as { mapFault?: "down" | "silent" }).mapFault;

const standIn: MapSupplier = async () => {
  if (fault() === "down") throw new Error("The map supplier did not answer");
  return (box, options) => {
    let { center, zoom } = options;
    let ring: Spot[] = [];
    let pins: { at: Spot; element: HTMLElement }[] = [];
    const ground = document.createElement("div");
    ground.dataset.map = "stand-in";
    ground.style.cssText =
      "position:absolute;inset:0;overflow:hidden;touch-action:none;cursor:grab;background-color:#f3ebe8;" +
      "background-image:linear-gradient(#e3d6d2 2px,transparent 2px),linear-gradient(90deg,#e3d6d2 2px,transparent 2px);" +
      "background-size:64px 64px";
    const drawing = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    drawing.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    const area = document.createElementNS("http://www.w3.org/2000/svg", "path");
    area.setAttribute("fill", "none");
    const shade = document.createElementNS("http://www.w3.org/2000/svg", "path");
    shade.setAttribute("fill", SHADE.color);
    shade.setAttribute("fill-opacity", String(SHADE.opacity));
    shade.setAttribute("fill-rule", "evenodd");
    area.setAttribute("stroke", "#7d1538");
    area.setAttribute("stroke-width", "3");
    drawing.append(shade, area);
    const layer = document.createElement("div");
    ground.append(drawing, layer);
    box.append(ground);

    /** The top left corner of the box, in pixels of the whole world. */
    const corner = () => {
      const [x, y] = project(center, zoom);
      return [x - ground.clientWidth / 2, y - ground.clientHeight / 2] as const;
    };
    const onScreen = (at: Spot) => {
      const [left, top] = corner();
      const [x, y] = project(at, zoom);
      return [x - left, y - top] as const;
    };
    const paint = () => {
      const [left, top] = corner();
      ground.style.backgroundPosition = `${-left % 64}px ${-top % 64}px`;
      ground.dataset.center = center.map((value) => value.toFixed(5)).join(",");
      ground.dataset.zoom = String(zoom);
      for (const [index, pin] of pins.entries()) {
        const [x, y] = onScreen(pin.at);
        const holder = layer.children[index] as HTMLElement;
        holder.style.transform = `translate(${x}px, ${y}px)`;
      }
      const corners = ring.map((spot) => onScreen(spot).join(" "));
      area.setAttribute("d", corners.length > 1 ? `M${corners.join("L")}${corners.length > 2 ? "Z" : ""}` : "");
      const all = `M0 0H${ground.clientWidth}V${ground.clientHeight}H0Z`;
      shade.setAttribute("d", corners.length > 2 ? all + area.getAttribute("d") : "");
    };
    const move = (to: Spot, nextZoom: number, byPerson: boolean) => {
      center = to;
      zoom = Math.min(options.maxZoom, Math.max(options.minZoom, nextZoom));
      paint();
      options.moving();
      options.moved(byPerson);
    };

    let from: { x: number; y: number; far: boolean } | undefined;
    let free = false;
    ground.addEventListener("pointerdown", (event) => {
      if (!(event.target as Element).closest("a, button")) from = { x: event.clientX, y: event.clientY, far: false };
    });
    ground.addEventListener("pointerup", (event) => {
      if (!from) return;
      const [x, y] = [event.clientX - from.x, event.clientY - from.y];
      const [left, top] = corner();
      const at = ground.getBoundingClientRect();
      if (Math.abs(x) + Math.abs(y) > 5) {
        const middle = project(center, zoom);
        move(unproject(middle[0] - x, middle[1] - y, zoom), zoom, true);
      } else options.clicked(unproject(left + event.clientX - at.left, top + event.clientY - at.top, zoom));
      from = undefined;
    });
    ground.addEventListener("wheel", (event) => {
      if (!free && options.cooperative) return;
      event.preventDefault();
      move(center, zoom - Math.sign(event.deltaY), true);
    });
    const resize = new ResizeObserver(paint);
    resize.observe(ground);
    paint();
    if (fault() !== "silent") queueMicrotask(options.ready);

    return {
      view: () => {
        const [left, top] = corner();
        const [west, north] = unproject(left, top, zoom);
        const [east, south] = unproject(left + ground.clientWidth, top + ground.clientHeight, zoom);
        return { center, zoom, bounds: [west, south, east, north] };
      },
      move: (to, nextZoom) => move(to, nextZoom, false),
      slide: (right, down) => {
        const [x, y] = project(center, zoom);
        move(unproject(x + right, y + down, zoom), zoom, false);
      },
      free: (on) => {
        free = on;
      },
      pins: (list) => {
        pins = list;
        layer.replaceChildren(
          ...list.map((pin) => {
            const holder = document.createElement("div");
            holder.style.cssText = "position:absolute;left:0;top:0;width:0;height:0";
            pin.element.style.position = "absolute";
            pin.element.style.transform = "translate(-50%, -100%)";
            holder.append(pin.element);
            return holder;
          }),
        );
        paint();
      },
      shape: (next) => {
        ring = next;
        paint();
      },
      remove: () => {
        resize.disconnect();
        ground.remove();
      },
    };
  };
};
