import { type Db, type RawBuilder, sql } from "../../db.ts";
import { metresBetween, type Point } from "../../geo.ts";
import { and, conditions, type Filters } from "./filters.ts";

const ORDER = {
  best: sql`checks desc, confirmed desc, facts desc, id desc`,
  newest: sql`published desc, id desc`,
  price_low: sql`low asc, id desc`,
  price_high: sql`high desc, id desc`,
};

export interface Result {
  id: string;
  type: string;
  typedAddress: string;
  latitude: number;
  longitude: number;
  areaSqft: number;
  bedrooms: number | null;
  nameEn: string;
  nameHi: string | null;
  low: number;
  high: number;
  sellers: number;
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

/** One row per property, with its lowest and highest price and number of sellers. */
export async function search(
  db: Db,
  input: Filters,
  take: number,
  skip: number,
  extra: RawBuilder<unknown>[] = [],
): Promise<Result[]> {
  const { rows } = await sql<Omit<Result, "photos" | "photoCount">>`
    with found as (
      select o.property_id as id, min(o.price_paise) as low, max(o.price_paise) as high,
        count(distinct o.seller_id)::int as sellers, max(o.availability_confirmed_at) as confirmed,
        min(o.published_at) as published
      from offer o join property p on p.id = o.property_id
      where ${and([...conditions(input), ...extra])}
      group by o.property_id
    ), ranked as (
      select f.*, p.type, p.typed_address, p.latitude, p.longitude, p.area_sqft, p.bedrooms, p.locality_id,
        p.status = 'frozen' as frozen,
        (p.location_from = 'site_visit')::int + (select count(distinct v.kind) from offer o join verification v on v.account_id = o.seller_id
          where o.property_id = f.id and o.status = 'live' and v.result = 'passed' and (v.expires_at is null or v.expires_at > now()))::int as checks,
        (select count(*) from jsonb_object_keys(p.details)) as facts
      from found f join property p on p.id = f.id
      order by ${input.sort === "best" ? sql`confirmed desc` : ORDER[input.sort]}
      limit ${input.sort === "best" ? 1000 : take + skip}
    )
    select r.id, r.type, r.typed_address, r.latitude, r.longitude, r.area_sqft, r.bedrooms, r.low, r.high, r.sellers,
      r.confirmed, r.published, r.frozen, l.name_en, l.name_hi,
      (select m.variants from media m join offer o on o.id = m.offer_id
        where o.property_id = r.id and o.status = 'live' and m.kind = 'photo' and m.state = 'ready'
        order by m.position, m.id limit 1) as photo
    from ranked r join locality l on l.id = r.locality_id
    order by ${ORDER[input.sort]}
    limit ${take} offset ${skip}`.execute(db);
  return withPhotos(db, rows);
}

export async function count(db: Db, input: Partial<Filters> & { intent: Filters["intent"] }): Promise<number> {
  const { rows } = await sql<{ total: number }>`
    select count(*)::int as total from (
      select 1 from offer o join property p on p.id = o.property_id where ${and(conditions(input))} group by o.property_id limit 1001
    ) t`.execute(db);
  return rows[0]!.total;
}

export function propertyCards(db: Db) {
  /** Facts about chosen properties, in the order asked for. Used by saved and compared lists. */
  const cards = async (ids: string[]) => {
    if (!ids.length) return [];
    const { rows } = await sql<Record<string, unknown> & { id: string }>`
      select p.id, p.type, p.typed_address, p.latitude, p.longitude, p.area_sqft, p.bedrooms, p.details - 'addedBy' - 'identity' as details,
        p.status = 'frozen' as frozen, l.name_en, l.name_hi, x.sale_low, x.sale_high, x.rent_low, x.rent_high, x.sellers, x.confirmed,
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
