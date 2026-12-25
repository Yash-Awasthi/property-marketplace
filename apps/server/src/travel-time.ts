/**
 * Travel by road to nearby places, and where a typed address lies, from the supplier of the map. It is told
 * only places: a point rounded to about a hundred metres, or an address. Never who is asking.
 */
import { z } from "zod";
import { asSystem } from "./acting.ts";
import { type Db, now, sql } from "./db.ts";
import { metresBetween } from "./geo.ts";
import { switches } from "./settings.ts";
import { supplierSlot } from "./supplier.ts";

export const limits = {
  /** No answer is kept longer than this, whatever an adapter says. */
  mostDays: 30,
  /** Addresses compared in one run. */
  hints: 20,
};

const WAYS = ["car", "two_wheeler", "bus"] as const;
export type Way = (typeof WAYS)[number];
/** Longitude and latitude. */
type Point = [number, number];

export interface TravelSupplier {
  name: string;
  /** How long its terms let an answer be kept. */
  keepDays: number;
  travel(ask: { from: Point; to: Point[]; way: Way }, signal: AbortSignal): Promise<unknown>;
  locate(ask: { address: string }, signal: AbortSignal): Promise<unknown>;
}

const travelShape = z.object({
  results: z.array(z.object({ metres: z.int().min(0).max(1e7), minutes: z.int().min(0).max(1e5) }).nullable()),
});
const locateShape = z.object({
  at: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable(),
});

export const travelSupplier = supplierSlot<TravelSupplier>({
  label: "travel time supplier",
  variable: "TRAVEL_TIME_SUPPLIER",
  on: () => switches.travelTime,
  standIn: () => ({
    name: "stand-in",
    keepDays: limits.mostDays,
    travel: async ({ to }) => ({ results: to.map(() => null) }),
    locate: async () => ({ at: null }),
  }),
});

const endOf = (supplier: TravelSupplier) =>
  new Date(Date.now() + Math.min(supplier.keepDays, limits.mostDays) * 86_400_000);

export interface Travel {
  way: Way;
  metres: number;
  minutes: number;
  askedAt: Date;
}

/** Where the supplier had no data, so that it is not asked for every visitor. */
const nothing = new Map<string, number>();

/** By place. Empty when there is no supplier, and short of ways when it is down or has no data. */
export async function travelTimes(
  db: Db,
  at: Point,
  places: { id: string; latitude: number; longitude: number }[],
): Promise<Map<string, Travel[]>> {
  const found = new Map<string, Travel[]>();
  const supplier = travelSupplier.get();
  if (!supplier || !places.length) return found;
  const from: Point = [Number(at[0].toFixed(3)), Number(at[1].toFixed(3))];
  const spot = from.join(",");
  const add = (placeId: string, travel: Travel) => found.set(placeId, [...(found.get(placeId) ?? []), travel]);

  const kept = await asSystem(() =>
    db
      .selectFrom("travelTime")
      .where("spot", "=", spot)
      .where("supplier", "=", supplier.name)
      .where(
        "placeId",
        "in",
        places.map((place) => place.id),
      )
      .where("endsAt", ">", now)
      .select(["placeId", "way", "metres", "minutes", "askedAt"])
      .execute(),
  );
  for (const { placeId, way, ...rest } of kept) add(placeId, { way: way as Way, ...rest });

  await Promise.all(
    WAYS.map(async (way) => {
      const keyOf = (placeId: string) => `${supplier.name}|${spot}|${way}|${placeId}`;
      const missing = places.filter(
        (place) =>
          !found.get(place.id)?.some((travel) => travel.way === way) &&
          (nothing.get(keyOf(place.id)) ?? 0) <= Date.now(),
      );
      if (!missing.length) return;
      const to = missing.map((place): Point => [place.longitude, place.latitude]);
      // Once only: a visitor is waiting for the page.
      const answer = await travelSupplier.ask(
        travelShape.refine((value) => value.results.length === to.length),
        (signal) => supplier.travel({ from, to, way }, signal),
        1,
      );
      if (!answer) return;
      const askedAt = new Date();
      const endsAt = endOf(supplier);
      const rows = answer.results.flatMap((result, index) => {
        const placeId = missing[index]!.id;
        if (!result) {
          if (nothing.size > 10_000) nothing.clear();
          nothing.set(keyOf(placeId), Date.now() + 86_400_000);
          return [];
        }
        add(placeId, { way, ...result, askedAt });
        return [{ spot, placeId, way, ...result, supplier: supplier.name, askedAt, endsAt }];
      });
      if (!rows.length || supplier.keepDays <= 0) return;
      await asSystem(() =>
        db
          .insertInto("travelTime")
          .values(rows)
          .onConflict((conflict) =>
            conflict.columns(["spot", "placeId", "way"]).doUpdateSet((eb) => ({
              metres: eb.ref("excluded.metres"),
              minutes: eb.ref("excluded.minutes"),
              supplier: eb.ref("excluded.supplier"),
              askedAt: eb.ref("excluded.askedAt"),
              endsAt: eb.ref("excluded.endsAt"),
            })),
          )
          .execute(),
      );
    }),
  );
  for (const ways of found.values()) ways.sort((a, b) => WAYS.indexOf(a.way) - WAYS.indexOf(b.way));
  return found;
}

/**
 * For waiting location checks: how far from the pin the supplier places the typed address. Only a hint for the
 * reviewer. Old hints go also when the feature is off.
 */
export async function compareAddresses(db: Db): Promise<void> {
  await sql`update offer_check set hint = null where (hint ->> 'until')::timestamptz <= now()`.execute(db);
  const supplier = travelSupplier.get();
  if (!supplier || supplier.keepDays <= 0) return;
  const mark = sql<string>`md5(concat_ws('|', p.typed_address, p.latitude, p.longitude))`;
  const { rows } = await sql<{
    offerId: string;
    address: string;
    latitude: number;
    longitude: number;
    mark: string;
  }>`select c.offer_id, p.typed_address || ', ' || p.pin_code as address, p.latitude, p.longitude, ${mark} as mark
    from offer_check c join offer o on o.id = c.offer_id join property p on p.id = o.property_id
    where c.kind = 'location' and c.result = 'pending' and o.status in ('checking', 'live')
      and (c.hint is null or c.hint ->> 'mark' <> ${mark})
    order by c.updated_at limit ${limits.hints}`.execute(db);
  for (const row of rows) {
    const answer = await travelSupplier.ask(locateShape, (signal) => supplier.locate({ address: row.address }, signal));
    if (!answer) return;
    const hint = {
      mark: row.mark,
      metres: answer.at
        ? Math.round(metresBetween([row.longitude, row.latitude], [answer.at.longitude, answer.at.latitude]))
        : null,
      askedAt: new Date(),
      until: endOf(supplier),
    };
    await db
      .updateTable("offerCheck")
      .set({ hint: JSON.stringify(hint) })
      .where("offerId", "=", row.offerId)
      .where("kind", "=", "location")
      .execute();
  }
}
