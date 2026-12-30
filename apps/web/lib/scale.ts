/** The size of the page that a zoom of the browser may give, against its own. */
export const [LEAST, MOST] = [0.5, 2];

/**
 * The zoom of the browser. A page can ask only for the density of the screen, which holds the scale of the system too,
 * and for the size of the window, which holds the bars of the browser too. The system goes in steps of a quarter, so
 * the second is exact enough to take the first apart.
 */
export function zoomOf(density: number, wide: number, high: number, ownDensity = true) {
  const about = Math.min(wide, high);
  if (!(about > 0) || !Number.isFinite(about)) return 1;
  return ownDensity ? density / Math.max(1, Math.round((density / about) * 4) / 4) : about;
}

/** What brings a zoom back to its limit, and 1 between the limits. */
export const backTo = (zoom: number) => Math.min(MOST, Math.max(LEAST, zoom)) / zoom;

let now = 1;
export const scale = () => now;
export const setScale = (value: number) => {
  now = value;
};

/** Breakpoints see the window and not the scaled page, so they move by the same part. */
export const fit = (query: string, by = now) =>
  by === 1 ? query : query.replace(/(\d*\.?\d+)px/g, (_, size) => `${+(size * by).toFixed(3)}px`);
/** A part of the window would be scaled like every length, but the window is not. */
export const unfit = (style: string, by = now) =>
  by === 1
    ? style
    : style.replace(/(\d*\.?\d+)(?=[dls]?v(?:h|w|min|max|i|b)\b)/g, (size) => String(+(+size / by).toFixed(4)));

/** Places on the screen, in the lengths that a style takes. */
export const inner = () => ({ width: innerWidth / now, height: innerHeight / now });
export function boxOf(element: Element) {
  const { left, top, width, height } = element.getBoundingClientRect();
  return new DOMRect(left / now, top / now, width / now, height / now);
}
