/**
 * The only file that speaks to the map supplier. A second supplier (Google, D-15)
 * is one more function with the shape of MapSupplier.
 */

export type Spot = [longitude: number, latitude: number];
export type Bounds = [west: number, south: number, east: number, north: number];

export interface SupplierMap {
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
  clicked: (at: Spot) => void;
}

/** Loads the supplier's code, then makes maps in a box. */
export type MapSupplier = () => Promise<(box: HTMLElement, options: MapOptions) => SupplierMap>;

/** Without a key there is no map, except a drawn stand-in on the developer's own computer. */
export function mapSupplier(): MapSupplier | null {
  const name = process.env.MAP_SUPPLIER;
  const key = process.env.MAP_KEY;
  if (name && key) return name === "mappls" ? mappls(key) : null;
  return location.hostname === "localhost" ? standIn : null;
}

/** A search box of a few metres, which lists what is shown at one point. */
export function boxAround([lng, lat]: Spot): string {
  return [lng - 0.0001, lat - 0.0001, lng + 0.0001, lat + 0.0001].map((value) => value.toFixed(5)).join(",");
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

let loading: Promise<Mappls> | undefined;

function load(src: string): Promise<Mappls> {
  loading ??= new Promise<Mappls>((done, fail) => {
    const script = document.createElement("script");
    const stop = () => {
      script.remove();
      loading = undefined;
      fail(new Error("The map supplier did not answer"));
    };
    script.src = src;
    script.onerror = stop;
    script.onload = () => {
      const { mappls } = window as unknown as { mappls?: Mappls };
      if (mappls) done(mappls);
      else stop();
    };
    document.head.append(script);
  });
  return loading;
}

const point = ([lng, lat]: Spot) => ({ lat, lng });

function mappls(key: string): MapSupplier {
  return async () => {
    const sdk = await load(`https://sdk.mappls.com/map/sdk/web?v=3.0&access_token=${encodeURIComponent(key)}`);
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
        pins: (list) => {
          pins.forEach(take);
          pins = list.map((pin) => new sdk.Marker({ map, position: point(pin.at), html: pin.element }));
        },
        shape: (ring) => {
          if (drawn) take(drawn);
          drawn = undefined;
          if (ring.length < 2) return;
          const look = { map, strokeColor: "#083f3b", strokeWeight: 3 };
          drawn =
            ring.length > 2
              ? new sdk.Polygon({ ...look, paths: ring.map(point), fillColor: "#f2bb30", fillOpacity: 0.35 })
              : new sdk.Polyline({ ...look, path: ring.map(point) });
        },
        remove: () => map.remove?.(),
      };
    };
  };
}

// The stand-in: a plain grid with no streets, names or borders.

const size = (zoom: number) => 256 * 2 ** zoom;

function project([lng, lat]: Spot, zoom: number): [number, number] {
  const y = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return [((lng + 180) / 360) * size(zoom), ((1 - y / Math.PI) / 2) * size(zoom)];
}

function unproject(x: number, y: number, zoom: number): Spot {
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
      "position:absolute;inset:0;overflow:hidden;touch-action:none;cursor:grab;background-color:#e6eedd;" +
      "background-image:linear-gradient(#cfdcc3 2px,transparent 2px),linear-gradient(90deg,#cfdcc3 2px,transparent 2px);" +
      "background-size:64px 64px";
    const drawing = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    drawing.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
    const area = document.createElementNS("http://www.w3.org/2000/svg", "path");
    area.setAttribute("fill", "rgb(242 187 48 / 35%)");
    area.setAttribute("stroke", "#083f3b");
    area.setAttribute("stroke-width", "3");
    drawing.append(area);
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
      area.style.fill = corners.length > 2 ? "" : "none";
    };
    const move = (to: Spot, nextZoom: number, byPerson: boolean) => {
      center = to;
      zoom = Math.min(options.maxZoom, Math.max(options.minZoom, nextZoom));
      paint();
      options.moved(byPerson);
    };

    let from: { x: number; y: number; far: boolean } | undefined;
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
      if (options.cooperative) return;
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
