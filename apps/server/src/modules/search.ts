import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, now, type RawBuilder, sql } from "../db.ts";
import { AppError } from "../errors.ts";
import { isSimple, metresBetween, type Point, polygonText } from "../geo.ts";
import { change, idParam, limit, signedIn } from "../http.ts";
import { PROPERTY_TYPES } from "../matching.ts";
import { pickAdvert } from "./commerce.ts";

const number = z.coerce.number<string>();
const list = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(item));

/** The web address of a search holds exactly these, so a copied link shows the same search. */
export const filters = z.strictObject({
  intent: z.enum(["sale", "rent"]).default("sale"),
  type: list(z.enum(PROPERTY_TYPES)).optional(),
  locality: list(z.uuid()).optional(),
  minPrice: number.int().min(0).optional(),
  maxPrice: number.int().min(1).optional(),
  minArea: number.positive().optional(),
  maxArea: number.positive().optional(),
  bedrooms: number.int().min(0).max(50).optional(),
  seller: z.enum(["owner", "representative", "broker", "builder"]).optional(),
  /** west,south,east,north */
  box: list(z.string())
    .pipe(z.tuple([number, number, number, number]))
    .optional(),
  /** lng,lat;lng,lat;... as drawn on the map */
  shape: z
    .string()
    .max(4000)
    .transform((value) => value.split(";").map((pair) => pair.split(",").map(Number)))
    .pipe(
      z
        .array(z.tuple([z.number().min(68).max(98), z.number().min(6).max(38)]))
        .min(3)
        .max(100),
    )
    .refine((ring) => isSimple(ring as Point[]), "The drawn lines cross")
    .optional(),
  /** Within this many kilometres of a chosen place such as an office. */
  near: list(z.string())
    .pipe(z.tuple([number, number]))
    .optional(),
  within: number.positive().max(100).default(5),
  sort: z.enum(["best", "newest", "price_low", "price_high"]).default("best"),
});
export type Filters = z.infer<typeof filters>;
const EMPTY = { sort: undefined, within: undefined, intent: undefined };

const and = (parts: RawBuilder<unknown>[]) => sql.join(parts, sql` and `);

function conditions(input: Partial<Filters> & { intent: Filters["intent"] }): RawBuilder<unknown>[] {
  const parts: RawBuilder<unknown>[] = [
    sql`o.status = 'live'`,
    sql`o.intent = ${input.intent}::offer_intent`,
    sql`p.status <> 'merged'`,
  ];
  if (input.type?.length) parts.push(sql`p.type = any(${input.type}::property_type[])`);
  if (input.locality?.length) parts.push(sql`p.locality_id = any(${input.locality}::uuid[])`);
  if (input.minPrice !== undefined) parts.push(sql`o.price_paise >= ${input.minPrice}`);
  if (input.maxPrice !== undefined) parts.push(sql`o.price_paise <= ${input.maxPrice}`);
  if (input.minArea !== undefined) parts.push(sql`p.area_sqft >= ${input.minArea}`);
  if (input.maxArea !== undefined) parts.push(sql`p.area_sqft <= ${input.maxArea}`);
  if (input.bedrooms !== undefined) parts.push(sql`p.bedrooms >= ${input.bedrooms}`);
  if (input.seller) parts.push(sql`o.seller_role = ${input.seller}::seller_role`);
  if (input.box) {
    const [west, south, east, north] = input.box;
    parts.push(sql`point(p.longitude, p.latitude) <@ box(point(${west}, ${south}), point(${east}, ${north}))`);
  }
  if (input.shape) parts.push(sql`point(p.longitude, p.latitude) <@ ${polygonText(input.shape as Point[])}::polygon`);
  if (input.near) {
    const [lng, lat] = input.near;
    const reachLat = (input.within ?? 5) / 111.2;
    const reachLng = reachLat / Math.cos((lat * Math.PI) / 180);
    parts.push(
      sql`point(p.longitude, p.latitude) <@ box(point(${lng - reachLng}, ${lat - reachLat}), point(${lng + reachLng}, ${lat + reachLat}))`,
    );
    parts.push(sql`((p.longitude - ${lng}) / ${reachLng}) ^ 2 + ((p.latitude - ${lat}) / ${reachLat}) ^ 2 <= 1`);
  }
  return parts;
}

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

async function count(db: Db, input: Partial<Filters> & { intent: Filters["intent"] }): Promise<number> {
  const { rows } = await sql<{ total: number }>`
    select count(*)::int as total from (
      select 1 from offer o join property p on p.id = o.property_id where ${and(conditions(input))} group by o.property_id limit 1001
    ) t`.execute(db);
  return rows[0]!.total;
}

/** When nothing fits, names the one filter that removes the most. */
async function whatToRelax(db: Db, input: Filters) {
  const set = Object.keys(input).filter((key) => !(key in EMPTY) && input[key as keyof Filters] !== undefined);
  const tries = await Promise.all(
    set.map(async (key) => ({ filter: key, results: await count(db, { ...input, [key]: undefined }) })),
  );
  return tries.sort((a, b) => b.results - a.results)[0] ?? null;
}

export async function searchModule(app: FastifyInstance) {
  const { db } = app;

  app.get("/search", async (request) => {
    const {
      limit: take,
      after,
      ...rest
    } = z
      .looseObject({ limit: number.int().min(1).max(50).default(20), after: number.int().min(0).max(1000).default(0) })
      .parse(request.query);
    const input = filters.parse(rest);
    const [items, total, advert] = await Promise.all([
      search(db, input, take, after),
      count(db, input),
      after === 0 ? pickAdvert(db, input.intent, input.locality) : null,
    ]);
    return {
      items,
      total: Math.min(total, 1000),
      more: total > 1000,
      next: after + items.length < Math.min(total, 1000) ? after + items.length : null,
      // Kept apart from the results, never counted with them.
      advert,
      relax: total === 0 ? await whatToRelax(db, input) : null,
    };
  });

  app.get("/search/map", async (request) => {
    const { zoom, ...rest } = z.looseObject({ zoom: number.min(3).max(22) }).parse(request.query);
    const input = filters.parse(rest);
    if (!input.box && !input.shape) throw new AppError("BAD_REQUEST", { fields: { box: "Send the visible area" } });
    // About 64 screen pixels per group.
    const cell = 360 / 2 ** (Math.round(zoom) + 2);
    const { rows } = await sql<{ latitude: number; longitude: number; count: number; low: number; id: string | null }>`
      select avg(latitude) as latitude, avg(longitude) as longitude, count(*)::int as count, min(low) as low,
        case when count(*) = 1 then min(id::text) end as id
      from (
        select p.id, p.latitude, p.longitude, min(o.price_paise) as low
        from offer o join property p on p.id = o.property_id
        where ${and(conditions(input))}
        group by p.id limit 20000
      ) found
      group by floor(longitude / ${cell}), floor(latitude / ${cell})
      limit 500`.execute(db);
    return { items: rows };
  });

  app.put("/me/saved/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      const property = await trx
        .selectFrom("property")
        .where("id", "=", id)
        .where("status", "!=", "merged")
        .select("id")
        .executeTakeFirst();
      if (!property) throw new AppError("NOT_FOUND");
      await trx
        .insertInto("savedProperty")
        .values({ accountId: person.id, propertyId: id })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
    return reply.status(204).send();
  });

  app.delete("/me/saved/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, (trx, person) =>
      trx.deleteFrom("savedProperty").where("accountId", "=", person.id).where("propertyId", "=", id).execute(),
    );
    return reply.status(204).send();
  });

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

  app.get("/me/saved", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("savedProperty")
      .where("accountId", "=", person.id)
      .select("propertyId")
      .orderBy("savedAt", "desc")
      .limit(200)
      .execute();
    return { items: await cards(rows.map((row) => row.propertyId)) };
  });

  app.get("/me/comparison", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("comparisonItem")
      .where("accountId", "=", person.id)
      .select("propertyId")
      .orderBy("slot")
      .execute();
    return { items: await cards(rows.map((row) => row.propertyId)) };
  });

  app.put("/me/comparison", async (request) => {
    const { properties } = z
      .object({
        properties: z
          .array(z.uuid())
          .max(4)
          .refine((ids) => new Set(ids).size === ids.length, "Each property once"),
      })
      .parse(request.body);
    await change(request, async (trx, person) => {
      await trx.deleteFrom("comparisonItem").where("accountId", "=", person.id).execute();
      if (!properties.length) return;
      const found = await trx
        .selectFrom("property")
        .where("id", "in", properties)
        .where("status", "!=", "merged")
        .select("id")
        .execute();
      if (found.length !== properties.length) throw new AppError("NOT_FOUND");
      await trx
        .insertInto("comparisonItem")
        .values(properties.map((propertyId, index) => ({ accountId: person.id, slot: index + 1, propertyId })))
        .execute();
    });
    return { items: await cards(properties) };
  });

  /** Addresses for search engines. Demonstration properties stay out. */
  app.get("/sitemap", async () => {
    const items = await db
      .selectFrom("property")
      .where("status", "=", "open")
      .where(sql<boolean>`details ->> 'demonstration' is null`)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom("offer")
            .whereRef("offer.propertyId", "=", "property.id")
            .where("offer.status", "=", "live")
            .select("offer.id"),
        ),
      )
      .select(["id", "updatedAt"])
      .orderBy("updatedAt", "desc")
      .limit(20_000)
      .execute();
    return { items };
  });

  /** Lets a visitor compare without an account. */
  app.get("/properties", async (request) => {
    const { ids } = z.object({ ids: list(z.uuid()).pipe(z.array(z.uuid()).min(1).max(4)) }).parse(request.query);
    return { items: (await cards(ids)).filter((card) => (card.sellers as number) > 0) };
  });

  const searchBody = z.object({
    name: z.string().trim().min(1).max(80),
    filters: z
      .record(z.string(), z.string().max(4000))
      .refine((value) => filters.safeParse(value).success, "Unknown filter"),
    frequency: z.enum(["instant", "daily", "weekly", "off"]).default("daily"),
  });

  app.get("/me/searches", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("savedSearch")
      .where("accountId", "=", person.id)
      .select(["id", "name", "filters", "frequency", "createdAt", "lastSentAt"])
      .orderBy("createdAt", "desc")
      .execute();
    return { items };
  });

  app.post("/me/searches", async (request, reply) => {
    const body = searchBody.parse(request.body);
    await limit(db, `searches:${signedIn(request).id}`, 50, 86_400);
    const saved = await change(request, (trx, person) =>
      trx
        .insertInto("savedSearch")
        .values({
          accountId: person.id,
          name: body.name,
          filters: JSON.stringify(body.filters),
          frequency: body.frequency,
          lastSentAt: now,
        })
        .returning(["id", "name", "filters", "frequency"])
        .executeTakeFirstOrThrow(),
    );
    return reply.status(201).send(saved);
  });

  app.patch("/me/searches/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({
        name: z.string().trim().min(1).max(80),
        frequency: z.enum(["instant", "daily", "weekly", "off"]),
      })
      .partial()
      .refine((value) => Object.keys(value).length > 0)
      .parse(request.body);
    const saved = await change(request, (trx, person) =>
      trx
        .updateTable("savedSearch")
        .set(body)
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .returning(["id", "name", "filters", "frequency"])
        .executeTakeFirst(),
    );
    if (!saved) throw new AppError("NOT_FOUND");
    return saved;
  });

  app.delete("/me/searches/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, (trx, person) =>
      trx.deleteFrom("savedSearch").where("id", "=", id).where("accountId", "=", person.id).execute(),
    );
    return reply.status(204).send();
  });
}

export const kilometres = (a: Point, b: Point) => metresBetween(a, b) / 1000;
