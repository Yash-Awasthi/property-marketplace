import { asSystem } from "../../acting.ts";
import { type Db, type RawBuilder, sql } from "../../db.ts";
import { metresBetween, type Point } from "../../geo.ts";
import { settings, switches } from "../../settings.ts";
import { and, conditions, type Filters, source } from "./filters.ts";
import { before, published, SORTS } from "./order.ts";
import { fromRows, rowCount, rowPage, type Wanted } from "./rows.ts";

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

/**
 * One row per property, with its lowest and highest price and number of sellers. `extra` are further conditions on
 * offers `o` and properties `p`; without `rowExtra`, the same ones on prepared rows `s`, they are asked live.
 */
export async function search(
  db: Db,
  input: Filters,
  take: number,
  skip: number,
  extra: RawBuilder<unknown>[] = [],
  rowExtra?: RawBuilder<unknown>[],
  /** How many there are, if the caller counts them anyway. */
  total?: Promise<number>,
): Promise<Result[]> {
  if ((rowExtra || !extra.length) && (await fromRows(db, input.sort))) {
    // Words are the one filter that can match next to nothing while the database expects plenty.
    const few = input.words ? (await (total ?? count(db, input))) <= settings.searchMost : false;
    const page = rowPage(input, take, skip, rowExtra ?? [], few) as RawBuilder<Found>;
    const { rows } = await page.execute(db);
    return withPhotos(db, rows);
  }
  const ranked =
    input.sort !== "best"
      ? sql`ranked as (select *, row_number() over (order by ${SORTS[input.sort]}) as rank from found)`
      : switches.publishedOrder
        ? published(input)
        : before;
  // The order counts the checks of the sellers, which are rows of theirs.
  const { rows } = await asSystem(() =>
    sql<Found>`
    with found as (
      select o.property_id as id, min(o.price_paise) as low, max(o.price_paise) as high,
        count(distinct o.seller_id)::int as sellers, max(o.availability_confirmed_at) as confirmed,
        min(o.published_at) as published, min(p.area_sqft) as area,
        min(seen.latitude) as latitude, min(seen.longitude) as longitude, bool_and(seen.exact) as exact_place
      from ${source()}
      where ${and([...conditions(input), ...extra])}
      group by o.property_id
    ), ${ranked}
    select r.id, p.type, p.typed_address, r.latitude, r.longitude, r.exact_place, p.area_sqft, p.bedrooms,
      r.low, r.high, r.sellers, total.all_low, total.all_high, total.all_sellers,
      r.confirmed, r.published, p.status = 'frozen' as frozen, l.name_en, l.name_hi, l.district,
      (select m.variants from media m join offer o on o.id = m.offer_id
        where o.property_id = r.id and o.status = 'live' and m.kind = 'photo' and m.state = 'ready'
        order by m.position, m.id limit 1) as photo
    from ranked r join property p on p.id = r.id join locality l on l.id = p.locality_id
    cross join lateral (
      select min(price_paise) as all_low, max(price_paise) as all_high, count(distinct seller_id)::int as all_sellers
      from offer where property_id = r.id and status = 'live' and intent = ${input.intent}::offer_intent
    ) total
    order by r.rank
    limit ${take} offset ${skip}`.execute(db),
  );
  return withPhotos(db, rows);
}

/** Stops counting at one more than can be listed. */
export const countOf = (input: Wanted, rows: boolean) =>
  rows
    ? rowCount(input)
    : sql<{ total: number }>`
        select count(*)::int as total from (
          select 1 from ${source()} where ${and(conditions(input))} group by o.property_id limit ${settings.searchMost + 1}
        ) t`;

/** Runs as the program, because the live conditions look at visits of our staff. Only a number comes back. */
export async function count(db: Db, input: Wanted): Promise<number> {
  const query = countOf(input, await fromRows(db));
  const { rows } = await asSystem(() => query.execute(db));
  return rows[0]!.total;
}

export function propertyCards(db: Db) {
  /** Facts about chosen properties, in the order asked for. Used by saved and compared lists. */
  const cards = async (ids: string[]) => {
    if (!ids.length) return [];
    const { rows } = await sql<Record<string, unknown> & { id: string }>`
      select p.id, p.type, p.typed_address, p.latitude, p.longitude, p.area_sqft, p.bedrooms, p.details - 'addedBy' - 'identity' as details,
        p.status = 'frozen' as frozen, l.name_en, l.name_hi, l.district, x.sale_low, x.sale_high, x.rent_low, x.rent_high, x.sellers, x.confirmed,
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
