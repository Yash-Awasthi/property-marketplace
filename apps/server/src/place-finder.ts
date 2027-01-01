/**
 * Finds a place that our own names do not know, for "near" in a search. The supplier is told the name and the
 * city, never who asks. Its terms do not let us keep what it finds, so nothing here is saved.
 */
import { z } from "zod";
import { type Db, sql } from "./db.ts";
import { env } from "./env.ts";
import { metresBetween } from "./geo.ts";
import { countMap } from "./limits.ts";
import { supplierSlot } from "./supplier.ts";

export const limits = {
  /** Farther from the middle of the city it is another place with the same name. */
  mostMetres: 40_000,
};

interface City {
  name: string;
  latitude: number;
  longitude: number;
}
interface PlaceFinder {
  name: string;
  find(ask: { name: string; city: City }, signal: AbortSignal): Promise<unknown>;
}

const shape = z.object({
  at: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable(),
});
const googleShape = z.object({
  status: z.string(),
  results: z.array(
    z.object({
      partial_match: z.boolean().optional(),
      types: z.array(z.string()).default([]),
      geometry: z.object({ location: z.object({ lat: z.number(), lng: z.number() }) }),
    }),
  ),
});
/** What comes back when only the city, the district or the pin code was understood. */
const TOO_WIDE = ["locality", "postal_code", "country"];

/** The Geocoding API, written from its public documentation and not yet tried with a key. */
const google = (key: string): PlaceFinder => ({
  name: "google",
  async find({ name, city }, signal) {
    const [south, west] = [city.latitude - 0.3, city.longitude - 0.3];
    const query = new URLSearchParams({
      address: `${name}, ${city.name}`,
      components: "country:IN",
      bounds: `${south},${west}|${south + 0.6},${west + 0.6}`,
      key,
    });
    const reply = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${query.toString()}`, {
      signal,
      redirect: "error",
    });
    if (!reply.ok) throw new Error(`The place finder answered ${reply.status}`);
    const { status, results } = googleShape.parse(await reply.json());
    if (status === "ZERO_RESULTS") return { at: null };
    if (status !== "OK") throw new Error("The place finder refused");
    const best = results.find(
      ({ partial_match, types }) =>
        !partial_match && !types.some((type) => TOO_WIDE.includes(type) || type.startsWith("administrative_area")),
    );
    const at = best?.geometry.location;
    return { at: at ? { latitude: at.lat, longitude: at.lng } : null };
  },
});

export const placeFinder = supplierSlot<PlaceFinder>({
  label: "place finder",
  variable: "PLACE_FINDER",
  on: () => true,
  standIn: () => ({ name: "stand-in", find: async () => ({ at: null }) }),
  adapters: {
    google: () => {
      // The terms of Google forbid its results on the map of another supplier.
      if (env.MAP_SUPPLIER !== "google" || !env.MAP_SERVER_KEY) {
        throw new Error("PLACE_FINDER=google needs MAP_SUPPLIER=google and MAP_SERVER_KEY");
      }
      return google(env.MAP_SERVER_KEY);
    },
  },
});

/** Longitude and latitude, or null. Each question counts as one map of the month. */
export async function findPlace(
  db: Db,
  name: string,
  cityId: string,
  address: string,
): Promise<[number, number] | null> {
  const finder = placeFinder.get();
  // A row of digits can be a phone number.
  if (!finder || /\p{N}{4}/u.test(name)) return null;
  const { rows } = await sql<City>`select name_en as name, latitude, longitude from locality
    where id = ${cityId} and kind = 'city'`.execute(db);
  const city = rows[0];
  if (!city || !(await countMap(db, address))) return null;
  const answer = await placeFinder.ask(shape, (signal) => finder.find({ name, city }, signal), 1);
  if (!answer?.at) return null;
  const at: [number, number] = [answer.at.longitude, answer.at.latitude];
  return metresBetween([city.longitude, city.latitude], at) <= limits.mostMetres ? at : null;
}
