import { afterEach, expect, test, vi } from "vitest";
import { backTo, boxOf, fit, inner, scale, setScale, unfit, zoomOf } from "./scale";

afterEach(() => {
  setScale(1);
  vi.unstubAllGlobals();
});

test("the zoom is told apart from the scale of the system and the bars of the browser", () => {
  for (const system of [1, 1.25, 1.5, 2])
    for (const zoom of [0.25, 0.33, 0.5, 0.67, 1, 1.5, 2, 2.5, 3, 4, 5]) {
      const [width, height] = [1920 / system, 1040 / system];
      const [wide, high] = [(width + 16) / (width / zoom), height / ((height - 90) / zoom)];
      expect(zoomOf(system * zoom, wide, high)).toBeCloseTo(zoom, 5);
    }
});

test("a bar beside or below the page is not a zoom", () => {
  expect(backTo(zoomOf(1, 2.6, 1.15))).toBe(1);
  expect(backTo(zoomOf(1.5, 1.01, 3))).toBe(1);
});

test("a window without a size, as in the background, changes nothing", () => {
  expect(zoomOf(1, 0, 0)).toBe(1);
  expect(zoomOf(1, Number.NaN, Number.POSITIVE_INFINITY)).toBe(1);
});

test("only a zoom past a limit is taken back, to the limit", () => {
  for (const zoom of [0.5, 1, 1.75, 2]) expect(backTo(zoom)).toBe(1);
  for (const zoom of [2.5, 3, 5]) expect(zoom * backTo(zoom)).toBeCloseTo(2);
  for (const zoom of [0.25, 0.33]) expect(zoom * backTo(zoom)).toBeCloseTo(0.5);
});

test("breakpoints and parts of the window follow the scale", () => {
  expect(fit("(min-width: 961px) and (max-width: 1679px)")).toBe("(min-width: 961px) and (max-width: 1679px)");
  setScale(0.5);
  expect(fit("(min-width: 960px) and (hover: hover)")).toBe("(min-width: 480px) and (hover: hover)");
  expect(unfit("height: calc(100dvh - 4rem); width: min(92vw, 30rem); --x: 1.5vmin")).toBe(
    "height: calc(200dvh - 4rem); width: min(184vw, 30rem); --x: 3vmin",
  );
});

test("lengths with a point, and those that are none, in a changed style", () => {
  expect(fit("(min-width: 12.5px) and (max-width: 1200px)", 2)).toBe("(min-width: 25px) and (max-width: 2400px)");
  expect(fit("(min-width: .5px)", 2)).toBe("(min-width: 1px)");
  expect(fit("(min-width: 40em)", 2)).toBe("(min-width: 40em)");
  expect(unfit("calc(100dvh - 12px)", 2)).toBe("calc(50dvh - 12px)");
  expect(unfit(".5vw 12.5vmin 40vb", 2)).toBe("0.25vw 6.25vmin 20vb");
  // Unscaled, a text comes back as it was written.
  expect(fit("(min-width: 0.50px)")).toBe("(min-width: 0.50px)");
  expect(unfit("0.50vw")).toBe("0.50vw");
});

test("places on the screen in the lengths that a style takes", () => {
  vi.stubGlobal("innerWidth", 1000);
  vi.stubGlobal("innerHeight", 600);
  vi.stubGlobal(
    "DOMRect",
    class {
      constructor(
        public left: number,
        public top: number,
        public width: number,
        public height: number,
      ) {}
    },
  );
  setScale(2);
  expect(scale()).toBe(2);
  expect(inner()).toEqual({ width: 500, height: 300 });
  const element = { getBoundingClientRect: () => ({ left: 10, top: 20, width: 30, height: 40 }) };
  expect({ ...boxOf(element as unknown as Element) }).toEqual({ left: 5, top: 10, width: 15, height: 20 });
});
