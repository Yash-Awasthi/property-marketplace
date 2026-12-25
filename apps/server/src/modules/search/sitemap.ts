import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, sql } from "../../db.ts";
import { districtHi } from "../../districts.ts";
import { AppError } from "../../errors.ts";
import { PROPERTY_TYPES } from "../../matching.ts";
import { settings, switches } from "../../settings.ts";

const { group: GROUP, leastListings: LEAST, keepMinutes: KEEP } = settings.siteList;

/** Rows `s` of public pages. Demonstration properties are never offered to a search engine. */
const REAL = sql`search_row s join property p on p.id = s.property_id
  and p.status = 'open' and p.details ->> 'demonstration' is null`;

/** A project with a page of its own is listed there, not as a property. */
const ownPage = () => (switches.projects ? sql`p.type = 'project'` : sql`false`);

/** Private owners are not put before search engines by name. */
const BUSINESS = sql`o.status = 'live' and o.seller_role in ('broker', 'builder')
  and exists (select 1 from property p where p.id = o.property_id and p.details ->> 'demonstration' is null)`;

interface Listed {
  place: string;
  nameEn: string;
  nameHi: string | null;
  district: string;
  type: string;
  intent: "sale" | "rent";
  count: number;
  changed: Date;
}

/** Every place, type and intent with enough listings for a page of its own. */
const listedPlaces = async (db: Db) =>
  (
    await sql<Listed>`
      select l.id as place, l.name_en, l.name_hi, l.district, f.type, f.intent, f.count, f.changed from (
        select place, s.type, s.intent, count(*)::int as count, max(s.published) as changed
        from ${REAL} cross join unnest(s.places) as place
        group by 1, 2, 3 having count(*) >= ${LEAST}
      ) f join locality l on l.id = f.place
      order by l.id, f.type, f.intent`.execute(db)
  ).rows;

export function sitemap(app: FastifyInstance) {
  const { db } = app;

  let kept: { until: number; rows: Promise<Listed[]> } | undefined;
  /** Counting everything takes seconds on a full database, so one answer serves for a while. */
  const places = () => {
    if (kept && kept.until > Date.now()) return kept.rows;
    const rows = listedPlaces(db);
    kept = { until: Date.now() + KEEP * 60_000, rows };
    rows.catch(() => {
      kept = undefined;
    });
    return rows;
  };

  /** The parts of the list of public pages, of at most 10,000 addresses each. */
  app.get("/sitemap", async () => {
    const { rows } = await sql<{ properties: number; projects: number; sellers: number }>`
      select (select count(distinct s.property_id) from ${REAL} where not ${ownPage()})::int as properties,
        (select count(distinct s.property_id) from ${REAL} where ${ownPage()})::int as projects,
        (select count(distinct o.seller_id) from offer o where ${BUSINESS})::int as sellers`.execute(db);
    const parts = (name: string, total: number) =>
      Array.from({ length: Math.ceil(total / GROUP) }, (_, at) => `${name}-${at}`);
    const { properties, projects, sellers } = rows[0]!;
    return {
      groups: [
        ...parts("properties", properties),
        ...parts("projects", projects),
        ...parts("places", (await places()).length),
        ...parts("sellers", sellers),
      ],
    };
  });

  app.get("/sitemap/:group", async (request) => {
    const { group } = z
      .object({ group: z.string().regex(/^(properties|projects|places|sellers)-\d{1,5}$/) })
      .parse(request.params);
    const [name, at] = group.split("-") as [string, string];
    const skip = Number(at) * GROUP;
    if (name === "places") return { items: (await places()).slice(skip, skip + GROUP) };
    if (name === "sellers") {
      const { rows } = await sql`
        select o.seller_id as id, max(o.updated_at) as changed from offer o where ${BUSINESS}
        group by o.seller_id order by o.seller_id limit ${GROUP} offset ${skip}`.execute(db);
      return { items: rows };
    }
    const which = name === "projects" ? ownPage() : sql`not ${ownPage()}`;
    const { rows } = await sql`
      select f.id, f.type, f.area_sqft, f.bedrooms, l.name_en, f.district, f.changed from (
        select p.id, p.type, p.area_sqft, p.bedrooms, p.locality_id, l.district,
          greatest(p.updated_at, (select max(o.updated_at) from offer o where o.property_id = p.id and o.status = 'live')) as changed
        from (
          select distinct s.property_id from ${REAL} where ${which} order by 1 limit ${GROUP} offset ${skip}
        ) page join property p on p.id = page.property_id join locality l on l.id = p.locality_id
      ) f join locality l on l.id = f.locality_id order by f.id`.execute(db);
    return { items: rows };
  });

  /** What a page such as "Flats for sale in Shankar Nagar" says beside its list. */
  app.get("/localities/:id/listings", { config: { reads: "page" } }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const { type, intent } = z
      .strictObject({ type: z.enum(PROPERTY_TYPES), intent: z.enum(["sale", "rent"]) })
      .parse(request.query);
    const { rows: found } = await sql<{
      latitude: number;
      longitude: number;
      radiusKm: number;
      parentId: string | null;
      stateCode: string;
      district: string;
    }>`
      select id, kind, name_en, name_hi, district, state_code, parent_id, latitude, longitude, radius_km
      from locality where id = ${id}`.execute(db);
    const place = found[0];
    if (!place) throw new AppError("NOT_FOUND");

    const [facts, others, near, prices, landmarks, above] = await Promise.all([
      sql<{ count: number; low: number | null; high: number | null; changed: Date | null }>`
        select count(*)::int as count, min(s.low) as low, max(s.high) as high, max(s.published) as changed
        from ${REAL} where s.places && ${[id]}::uuid[] and s.type = ${type}::property_type
          and s.intent = ${intent}::offer_intent`.execute(db),
      // Other pages of the same place, and the same page of places inside or beside it.
      sql`
        select s.type, s.intent, count(*)::int as count from ${REAL} where s.places && ${[id]}::uuid[]
        group by 1, 2 having count(*) >= ${LEAST} order by count desc`.execute(db),
      sql`
        select l.id, l.name_en, l.name_hi, f.count from (
          select l.id, count(*)::int as count from locality l
          join ${REAL} on s.places && array[l.id]
          where (l.parent_id = ${id} or (l.parent_id = ${place.parentId}::uuid and l.id <> ${id}))
            and s.type = ${type}::property_type and s.intent = ${intent}::offer_intent
          group by l.id having count(*) >= ${LEAST}
        ) f join locality l on l.id = f.id order by f.count desc, l.name_en limit 12`.execute(db),
      sql`
        select month, median_paise_per_sqft, record_count from locality_price
        where locality_id = ${id} and type = ${type}::property_type and intent = ${intent}::offer_intent
          and record_count >= ${settings.trendMinimumRecords}
        order by month desc limit 1`.execute(db),
      sql`
        select kind, name_en, name_hi, km from (
          select kind, name_en, name_hi, round((111.2 * sqrt((latitude - ${place.latitude}) ^ 2
            + ((longitude - ${place.longitude}) * cos(radians(${place.latitude}))) ^ 2))::numeric, 1)::float8 as km
          from place
          where point(longitude, latitude) <@ box(
            point(${place.longitude - 0.1}, ${place.latitude - 0.1}), point(${place.longitude + 0.1}, ${place.latitude + 0.1}))
        ) t order by km limit 6`.execute(db),
      sql`
        with recursive up as (
          select id, parent_id, name_en, name_hi, 0 as step from locality where id = ${place.parentId}::uuid
          union all select l.id, l.parent_id, l.name_en, l.name_hi, up.step + 1 from locality l join up on l.id = up.parent_id
        ) select id, name_en, name_hi from up order by step`.execute(db),
    ]);
    const { radiusKm: _, parentId: __, ...shown } = place;
    return {
      place: { ...shown, districtHi: await districtHi(db, place.stateCode, place.district) },
      above: above.rows,
      ...facts.rows[0]!,
      /** False: too few real listings for a page that search engines should know. */
      enough: facts.rows[0]!.count >= LEAST,
      others: others.rows,
      near: near.rows,
      price: prices.rows[0] ?? null,
      landmarks: landmarks.rows,
    };
  });
}
