import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("tells a person's movement of a Google map from our own", async () => {
  vi.stubEnv("MAP_SUPPLIER", "google");
  vi.stubEnv("MAP_KEY", "a key");
  let at = { lat: 21, lng: 81 };
  const told: Record<string, (event?: object) => void> = {};
  const spot = ({ lat, lng }: typeof at) => ({ lat: () => lat, lng: () => lng });
  class Made {
    addListener = (name: string, run: () => void) => Object.assign(told, { [name]: run });
    getCenter = () => spot(at);
    setOptions = ({ center }: { center: typeof at }) => {
      at = center;
    };
  }
  const page: Record<string, unknown> = {};
  let asked = "";
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", {
    documentElement: { lang: "hi" },
    createElement: () => ({}),
    head: {
      append: (script: { src: string }) => {
        asked = script.src;
        page.google = { maps: { Map: Made } };
        (page.mapLoaded as () => void)();
      },
    },
  });
  const { mapSupplier } = await import("./map-supplier");
  const create = await mapSupplier()!();
  const [ready, moved, clicked] = [vi.fn(), vi.fn(), vi.fn()];
  const options = { center: [81, 21] as [number, number], zoom: 12, minZoom: 4, maxZoom: 18, cooperative: true };
  const map = create({} as HTMLElement, { ...options, ready, moved, moving: () => {}, clicked });
  expect(new URL(asked).searchParams.get("region")).toBe("IN");

  told.idle!();
  expect([ready.mock.calls.length, moved.mock.calls.length]).toEqual([1, 0]);
  map.move([82, 22], 13);
  told.idle!();
  at = { lat: 23, lng: 83 };
  told.idle!();
  // The box only changed its size.
  told.idle!();
  expect(moved.mock.calls).toEqual([[false], [true], [false]]);
  told.click!({ latLng: spot({ lat: 1, lng: 2 }) });
  expect(clicked).toHaveBeenCalledWith([2, 1]);
});
