/** Where a local advert is shown: circles for people, hexagons for the index. */
import { cellToLatLng, getHexagonEdgeLengthAvg, gridDisk, latLngToCell, UNITS } from "h3-js";
import { metresBetween } from "./geo.ts";

export interface Circle {
  name: string;
  latitude: number;
  longitude: number;
  km: number;
}

/** About 1.4 km from the middle to an edge. Small enough to leave most adverts out, large enough for a whole city. */
const SIZE = 7;
const EDGE_KM = getHexagonEdgeLengthAvg(SIZE, UNITS.km);
const asNumber = (cell: string) => BigInt(`0x${cell}`).toString();

export const cellOf = (at: { latitude: number; longitude: number }) =>
  asNumber(latLngToCell(at.latitude, at.longitude, SIZE));

/** Every hexagon that a circle can touch. */
export function cellsOf(circles: Circle[]): string[] {
  const found = new Set<string>();
  for (const { latitude, longitude, km } of circles) {
    const steps = Math.ceil((km + 2 * EDGE_KM) / (EDGE_KM * 1.5));
    for (const cell of gridDisk(latLngToCell(latitude, longitude, SIZE), steps)) {
      const [lat, lng] = cellToLatLng(cell);
      if (metresBetween([lng, lat], [longitude, latitude]) <= (km + 2 * EDGE_KM) * 1000) found.add(asNumber(cell));
    }
  }
  return [...found];
}

export const inside = (circles: Circle[], at: { latitude: number; longitude: number }) =>
  circles.some(
    ({ latitude, longitude, km }) => metresBetween([at.longitude, at.latitude], [longitude, latitude]) <= km * 1000,
  );
