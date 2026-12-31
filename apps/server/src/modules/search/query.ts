import { type Db, type RawBuilder, sql } from "../../db.ts";
import { metresBetween, type Point } from "../../geo.ts";
import { settings } from "../../settings.ts";
import type { Filters } from "./filters.ts";
import { rowCount, rowPage, type Wanted } from "./rows.ts";

export interface Result {
  id: string;
  type: string;
  typedAddress: string;
  /** Of the locality when `exactPlace` is false. */
  latitude: number;
  longitude: number;
  exactPlace: boolean;
  areaSqft: number;
  bedrooms: number | null;
  nameEn: string;
  nameHi: string | null;
  /** Prices and sellers that match the filters. */
  low: number;
  high: number;
  sellers: number;
  /** The same for all sellers of the property with this intent. */
  allLow: number;
  allHigh: number;
  allSellers: number;
  confirmed: Date;
  published: Date;
  frozen: boolean;
  /** Accounts that opened it. */
  views: number;
  photo: unknown;
  photos: unknown[];
  photoCount: number;
}

/** Adds the first five photos of all live sellers, in one query for the whole list. The same file counts once. */
export async function withPhotos<T extends { id: string }>(db: Db, cards: T[]) {
  if (!cards.length) return [];
  const { rows } = await sql<{ id: string; photos: unknown[]; total: number }>`
    select f.property_id as id, count(*)::int as total,
      jsonb_path_query_array(jsonb_agg(f.variants order by f.position, f.id), '$[0 to 4]') as photos
    from (
      select distinct on (o.property_id, coalesce(encode(m.sha256, 'hex'), m.id::text)) o.property_id, m.id, m.variants, m.position
      from media m join offer o on o.id = m.offer_id
      where o.property_id = any(${cards.map((card) => card.id)}::uuid[]) and o.status = 'live' and m.kind = 'photo' and m.state = 'ready'
      order by o.property_id, coalesce(encode(m.sha256, 'hex'), m.id::text), m.position, m.id
    ) f
    group by f.property_id`.execute(db);
  const by = new Map(rows.map((row) => [row.id, row]));
  return cards.map((card) => ({
    ...card,
    photos: by.get(card.id)?.photos ?? [],
    photoCount: by.get(card.id)?.total ?? 0,
  }));
}

type Found = Omit<Result, "photos" | "photoCount">;

/** One row per property, with its lowest and highest price and number of sellers. */
export async function search(
  db: Db,
  input: Filters,
  take: number,
  skip: number,
  /** Further conditions on rows `s`. */
  extra: RawBuilder<unknown>[] = [],
  /** How many there are, if the caller counts them anyway. */
  total?: Promise<number>,
): Promise<Result[]> {
  // Words are the one filter that can match next to nothing while the database expects plenty.
  const few = input.words ? (await (total ?? count(db, input))) <= settings.searchMost : false;
  const page = rowPage(input, take, skip, extra, few) as RawBuilder<Found>;
  const { rows } = await page.execute(db);
  return withPhotos(db, rows);
}

/** Stops counting at one more than can be listed. */
export async function count(db: Db, input: Wanted): Promise<number> {
  const { rows } = await rowCount(input).execute(db);
  return rows[0]!.total;
}

export function propertyCards(db: Db) {
  /** Facts about chosen properties, in the order asked for. Used by saved and compared lists. */
  const cards = async (ids: string[]) => {
    if (!ids.length) return [];
    const { rows } = await sql<Record<string, unknown> & { id: string }>`
      select p.id, p.type, p.typed_address, p.latitude, p.longitude, p.area_sqft, p.bedrooms, p.details - 'addedBy' - 'identity' as details,
        p.status = 'frozen' as frozen, views_of(p.id) as views, l.name_en, l.name_hi, l.district, x.sale_low, x.sale_high, x.rent_low, x.rent_high, x.sellers, x.confirmed,
        (select m.variants from media m join offer o on o.id = m.offer_id
          where o.property_id = p.id and o.status = 'live' and m.kind = 'photo' and m.state = 'ready' order by m.position, m.id limit 1) as photo
      from property p join locality l on l.id = p.locality_id
      cross join lateral (
        select min(price_paise) filter (where intent = 'sale') as sale_low, max(price_paise) filter (where intent = 'sale') as sale_high,
          min(price_paise) filter (where intent = 'rent') as rent_low, max(price_paise) filter (where intent = 'rent') as rent_high,
          count(distinct seller_id)::int as sellers, max(availability_confirmed_at) as confirmed
        from offer where property_id = p.id and status = 'live'
      ) x
      where p.id = any(${ids}::uuid[])`.execute(db);
    const by = new Map(rows.map((row) => [row.id, row]));
    return withPhotos(
      db,
      ids.flatMap((id) => by.get(id) ?? []),
    );
  };
  return cards;
}

export const kilometres = (a: Point, b: Point) => metresBetween(a, b) / 1000;
