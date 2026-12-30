import type { Bounds, Spot } from "./map-supplier";

/** The server takes no larger shape and no more corners, see filters.ts. */
export const MOST_KM2 = 10_000;
export const MOST_CORNERS = 100;

const side = ([ax, ay]: Spot, [bx, by]: Spot, [cx, cy]: Spot) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/** True when the lines of the shape meet only at its corners. */
export function isSimple(ring: Spot[]): boolean {
  const count = ring.length;
  for (let one = 0; one < count; one++) {
    for (let two = one + 1; two < count; two++) {
      // Neighbours share a corner.
      if (two === one + 1 || (one === 0 && two === count - 1)) continue;
      const [a, b, c, d] = [ring[one]!, ring[(one + 1) % count]!, ring[two]!, ring[(two + 1) % count]!];
      if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0) return false;
    }
  }
  return true;
}

export function squareKm(ring: Spot[]): number {
  const middle = ring.reduce((sum, [, lat]) => sum + lat, 0) / ring.length;
  const [across, up] = [111.32 * Math.cos((middle * Math.PI) / 180), 110.57];
  const twice = ring.reduce((sum, [lng, lat], index) => {
    const [nextLng, nextLat] = ring[(index + 1) % ring.length]!;
    return sum + lng * nextLat - nextLng * lat;
  }, 0);
  return Math.abs((twice / 2) * across * up);
}

/** The same shape with fewer corners, the least telling ones left out first. */
export function simpler(ring: Spot[], most: number): Spot[] {
  let now = ring;
  while (now.length > most) {
    const shape = now;
    const next = shape
      .map((spot, index) => ({
        index,
        size: Math.abs(side(shape.at(index - 1)!, spot, shape[(index + 1) % shape.length]!)),
      }))
      .sort((a, b) => a.size - b.size)
      .map(({ index }) => shape.toSpliced(index, 1))
      .find(isSimple);
    if (!next) break;
    now = next;
  }
  return now;
}

/** A square on the ground in the middle of a view, a little more than half as wide as it. */
export function squareIn([west, south, east, north]: Bounds): Spot[] {
  const [lng, lat] = [(west + east) / 2, (south + north) / 2];
  const flat = Math.cos((lat * Math.PI) / 180);
  const half = Math.min((east - west) * flat, north - south) * 0.29;
  const across = half / flat;
  return [
    [lng - across, lat + half],
    [lng + across, lat + half],
    [lng + across, lat - half],
    [lng - across, lat - half],
  ];
}

export const between = ([aLng, aLat]: Spot, [bLng, bLat]: Spot): Spot => [(aLng + bLng) / 2, (aLat + bLat) / 2];
