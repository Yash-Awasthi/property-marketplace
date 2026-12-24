export type Point = [longitude: number, latitude: number];

const RADIUS_M = 6_371_008.8;
const SQFT_PER_SQM = 10.763910416709722;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

export const SQFT = { sqft: 1, sqm: SQFT_PER_SQM, sqyd: 9, decimal: 435.6, acre: 43_560, hectare: 107_639.10416709722 };
export type AreaUnit = keyof typeof SQFT;

export function metresBetween([lngA, latA]: Point, [lngB, latB]: Point): number {
  const dLat = radians(latB - latA);
  const dLng = radians(lngB - lngA);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(latA)) * Math.cos(radians(latB)) * Math.sin(dLng / 2) ** 2;
  return 2 * RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Area of a small shape on flat ground. Good to well under 1% for a plot. */
export function areaSqft(ring: Point[]): number {
  const [lng0, lat0] = ring[0]!;
  const flat = ring.map(([lng, lat]) => [
    radians(lng - lng0) * RADIUS_M * Math.cos(radians(lat0)),
    radians(lat - lat0) * RADIUS_M,
  ]);
  const twice = flat.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = flat[(i + 1) % flat.length]!;
    return sum + x! * nextY! - nextX! * y!;
  }, 0);
  return (Math.abs(twice) / 2) * SQFT_PER_SQM;
}

/** About a centimetre. Corners closer than this are one corner. */
const SAME = 1e-7;

export const repeatsCorner = (ring: Point[]): boolean =>
  ring.some((a, i) => ring.slice(i + 1).some((b) => Math.abs(a[0] - b[0]) < SAME && Math.abs(a[1] - b[1]) < SAME));

/** On which side of the line from a to b the point lies: 1, -1, or 0 on the line. */
function side(a: Point, b: Point, c: Point): number {
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return Math.abs(cross) < 1e-14 ? 0 : Math.sign(cross);
}
const between = (a: number, b: number, value: number) =>
  value >= Math.min(a, b) - SAME && value <= Math.max(a, b) + SAME;

/** Crossing, touching and lying on each other all count. */
function meet(a: Point, b: Point, c: Point, d: Point): boolean {
  const on = (p: Point, q: Point, r: Point) =>
    side(p, q, r) === 0 && between(p[0], q[0], r[0]) && between(p[1], q[1], r[1]);
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}

/** True when the sides of the shape meet only at its corners. */
export function isSimple(ring: Point[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const [a, b, next] = [ring[i]!, ring[(i + 1) % n]!, ring[(i + 2) % n]!];
    // A side that turns straight back lies on the one before it.
    const back = (a[0] - b[0]) * (next[0] - b[0]) + (a[1] - b[1]) * (next[1] - b[1]) > 0;
    if (side(a, b, next) === 0 && back) return false;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (meet(a, b, ring[j]!, ring[(j + 1) % n]!)) return false;
    }
  }
  return true;
}

export function contains(ring: Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Text form of PostgreSQL's polygon. A shrunk copy ignores sides shared by neighbours. */
export function polygonText(ring: Point[], shrink = 0): string {
  const cx = ring.reduce((sum, point) => sum + point[0], 0) / ring.length;
  const cy = ring.reduce((sum, point) => sum + point[1], 0) / ring.length;
  return `(${ring.map(([x, y]) => `(${x + (cx - x) * shrink},${y + (cy - y) * shrink})`).join(",")})`;
}

/** Degrees that cover this many metres in every direction. */
export const degreesFor = (metres: number, latitude: number) =>
  metres / (111_320 * Math.max(0.2, Math.cos(radians(latitude))));
