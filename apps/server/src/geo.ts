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

const turn = (a: Point, b: Point, c: Point) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));

/** True when no two sides of the shape cross. */
export function isSimple(ring: Point[]): boolean {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [ring[i]!, ring[(i + 1) % n]!, ring[j]!, ring[(j + 1) % n]!];
      if (turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b)) return false;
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
