import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, type RawBuilder, sql } from "../db.ts";
import { districtHi } from "../districts.ts";
import { AppError } from "../errors.ts";
import { change, idParam } from "../http.ts";
import { addressOf, countMap } from "../limits.ts";
import { holdsProperties } from "../matching.ts";
import { budgets } from "../measured.ts";
import { plain, soundsOf } from "../names.ts";
import { registeredPrices } from "../registered-prices.ts";
import { settings, switches } from "../settings.ts";
import { stateRules } from "../state-rules.ts";

/** A place and everything inside it: a city has its localities, a district its cities. A joined area is the one it became. */
export const insideAny = (chosen: RawBuilder<unknown>) => sql<string>`(with recursive inside(id) as (
  select coalesce(l.merged_into, l.id) from locality l where l.id in (${chosen})
  union select l.id from locality l join inside i on l.parent_id = i.id) select id from inside)`;
export const insideOf = (...ids: string[]) => insideAny(sql`select unnest(${ids}::uuid[])`);

/** The chosen places, and with `around` also those that people of a chosen city mean. */
export const chosenPlaces = (ids: string[], around?: "1") =>
  around
    ? sql`select unnest(${ids}::uuid[]) union select place_id from city_around where city_id = any(${ids}::uuid[])`
    : sql`select unnest(${ids}::uuid[])`;

/** How many public properties lie in a place, for sale and to rent. */
async function countIn(db: Db, id: string): Promise<Record<string, number>> {
  const { rows } = await sql<{ intent: string; properties: number }>`
    select intent, count(*)::int as properties from search_row where places && ${[id]}::uuid[] group by intent`.execute(
    db,
  );
  return Object.fromEntries(rows.map((row) => [row.intent, row.properties]));
}

const PLACE = ["id", "kind", "parentId", "nameEn", "nameHi", "district", "tehsil", "stateCode"] as const;

type Step = { id: string; kind: string; nameEn: string; nameHi: string | null };

type Row = { id: string; stateCode: string; district: string; nameEn: string };
interface City {
  id: string;
  cityId: string;
  cityEn: string;
  cityHi: string | null;
  nearEn: string | null;
  nearHi: string | null;
}
/**
 * What a place is shown with: its district in Hindi, the city it lies in, and for a name that a city has twice
 * another place close to it, so that the two can be told apart.
 */
async function told<T extends Row>(db: Db, items: T[]) {
  const ids = items.map((item) => item.id);
  const { rows } = await sql<City>`
    select l.id, c.id as city_id, c.name_en as city_en, c.name_hi as city_hi, n.name_en as near_en, n.name_hi as near_hi
    from locality l join locality c on c.id = l.parent_id and c.kind = 'city'
    left join lateral (
      select o.name_en, o.name_hi from locality o
      where o.parent_id = l.parent_id and o.id <> l.id and o.merged_into is null and lower(o.name_en) <> lower(l.name_en)
        and exists (select 1 from locality t where t.parent_id = l.parent_id and t.id <> l.id and t.merged_into is null
          and lower(t.name_en) = lower(l.name_en))
      order by point(o.longitude, o.latitude) <-> point(l.longitude, l.latitude) limit 1
    ) n on true
    where l.id = any(${ids}::uuid[])`.execute(db);
  const cities = new Map(rows.map(({ id, ...city }) => [id, city]));
  return Promise.all(
    items.map(async (item) => ({
      ...item,
      districtHi: await districtHi(db, item.stateCode, item.district),
      ...cities.get(item.id),
    })),
  );
}

/** Places by their ids, as a list offers them. */
export async function placesOf(db: Db, ids: string[]) {
  const rows = ids.length
    ? await db.selectFrom("locality").where("id", "in", ids).select(PLACE).select(["latitude", "longitude"]).execute()
    : [];
  return new Map((await told(db, rows)).map((place) => [place.id, place]));
}

/** Exact names first, then the start of a name, then the same sound, then what only resembles it. */
function placeSearch(q: string) {
  const text = plain(q).toLowerCase();
  const sounds = soundsOf(q);
  const starts = `${text.replace(/[\\%_]/g, "\\$&")}%`;
  // Each branch can use an index. Two sounds are too few for one unless they start a word.
  const sounding = sounds.flatMap((sound) =>
    sound.length > 2
      ? [sql<boolean>`search_keys like ${`%${sound}%`}`, sql<boolean>`${sound} <% search_keys`]
      : sound.length > 1
        ? [sql<boolean>`search_keys like ${`${sound}%`}`, sql<boolean>`search_keys like ${`% ${sound}%`}`]
        : [],
  );
  const matches = [
    sql<boolean>`name_en ilike ${starts}`,
    sql<boolean>`name_hi ilike ${starts}`,
    sql<boolean>`${text} <% name_en`,
    sql<boolean>`${text} <% name_hi`,
    ...sounding,
  ];
  const tier = sql`case
    when lower(name_en) = ${text} or lower(name_hi) = ${text}
      or exists (select 1 from unnest(aliases) a where lower(a) = ${text}) then 0
    when name_en ilike ${starts} or name_hi ilike ${starts}
      or exists (select 1 from unnest(aliases) a where a ilike ${starts}) then 1
    when ' ' || search_keys || ' ' like any(${sounds.map((sound) => `% ${sound} %`)}::text[]) then 2
    when ' ' || search_keys like any(${sounds.map((sound) => `% ${sound}%`)}::text[]) then 3
    else 4 end`;
  const size = sql`case kind when 'city' then 0 when 'locality' then 1 when 'district' then 2 else 3 end`;
  const likeness = sql`greatest(similarity(name_en, ${text}), similarity(coalesce(name_hi, ''), ${text}),
    word_similarity(${sounds[0] ?? ""}, search_keys))`;
  return { matches, tier, size, likeness };
}

export async function places(app: FastifyInstance) {
  const { db } = app;

  /** Names of cities and colonies inside a part of the map. */
  app.get("/map-names", async (request, reply) => {
    const { box } = z
      .object({
        box: z
          .string()
          .regex(/^-?\d{1,3}(\.\d{1,5})?(,-?\d{1,3}(\.\d{1,5})?){3}$/)
          .transform((text) => text.split(",").map(Number) as [number, number, number, number]),
      })
      .parse(request.query);
    const [west, south, east, north] = box;
    reply.header("cache-control", "public, max-age=300");
    return {
      items: await db
        .selectFrom("locality")
        .select(["id", "nameEn", "nameHi", "longitude", "latitude"])
        .where("kind", "in", ["city", "locality"])
        .where("mergedInto", "is", null)
        .where("longitude", ">=", west)
        .where("longitude", "<=", east)
        .where("latitude", ">=", south)
        .where("latitude", "<=", north)
        .orderBy(sql`kind = 'city'`, "desc")
        .orderBy("nameEn")
        .limit(200)
        .execute(),
    };
  });

  app.get("/localities", async (request, reply) => {
    const { q, state, listing, city } = z
      .object({
        q: z.string().trim().min(2).max(80),
        state: z.string().length(2).optional(),
        /** For a listing: only the places a property can lie in. */
        listing: z.literal("1").optional(),
        /** Places of this city come first. */
        city: z.uuid().optional(),
      })
      .parse(request.query);
    const { matches, tier, size, likeness } = placeSearch(q);
    const items = await db
      .selectFrom("locality")
      .$if(state !== undefined, (query) => query.where("stateCode", "=", state!))
      .$if(listing !== undefined, (query) => query.where(holdsProperties))
      .where("mergedInto", "is", null)
      .where((eb) => eb.or(matches))
      .select(PLACE)
      .select(["latitude", "longitude"])
      .orderBy(
        sql`${tier} + case when ${city ?? null}::uuid is null or ${city ?? null}::uuid in (id, parent_id) then 0 else 2 end`,
      )
      .orderBy(size)
      .orderBy(likeness, "desc")
      .orderBy("nameEn")
      .limit(10)
      .execute();
    // The same for everybody, and asked again with each letter that is typed and taken back.
    reply.header("cache-control", "public, max-age=60");
    return { items: await told(db, items) };
  });

  /** The cities to choose from, those with the most properties first. */
  app.get("/cities", async (_request, reply) => {
    const { rows } = await sql<{ id: string; nameEn: string; nameHi: string | null; properties: number }>`
      select l.id, l.name_en, l.name_hi,
        (select count(*)::int from search_row s where s.places && array[l.id]) as properties
      from locality l where l.kind = 'city' order by properties desc, name_en limit 100`.execute(db);
    reply.header("cache-control", "public, max-age=300");
    return { items: rows };
  });

  /** States and their districts, by name. */
  app.get("/districts", async (_request, reply) => {
    const { rows } = await sql<{
      id: string;
      parentId: string | null;
      kind: string;
      nameEn: string;
      nameHi: string | null;
      district: string;
    }>`
      select id, parent_id, kind, name_en, name_hi, district from locality
      where kind in ('state', 'district') and merged_into is null order by name_en`.execute(db);
    reply.header("cache-control", "public, max-age=3600");
    return {
      states: rows.filter(({ kind }) => kind === "state").map(({ id, nameEn, nameHi }) => ({ id, nameEn, nameHi })),
      districts: rows
        .filter(({ kind, parentId }) => kind === "district" && parentId)
        // "Raipur District" is the full name. In a list of districts its own name is enough.
        .map(({ id, parentId, nameEn, nameHi }) => ({
          id,
          stateId: parentId,
          nameEn: nameEn.replace(/ District$/, ""),
          nameHi: nameHi?.replace(/ ज़िला$/, "") ?? null,
        })),
    };
  });

  /** Usual prices of each city in rupees, for the links of the menu. */
  app.get("/budgets", async (_request, reply) => {
    reply.header("cache-control", "public, max-age=3600");
    return { cities: await budgets(db) };
  });

  /** One step down from a place, or the top: states, or what lies in no other place. */
  app.get("/place-steps", async (request, reply) => {
    const { in: inside } = z.object({ in: z.uuid().optional() }).parse(request.query);
    const { rows: above } = await sql<Step & { depth: number }>`
      with recursive up as (
        select id, parent_id, kind, name_en, name_hi, 0 as depth from locality where id = ${inside ?? null}::uuid and merged_into is null
        union all select l.id, l.parent_id, l.kind, l.name_en, l.name_hi, up.depth + 1 from locality l join up on l.id = up.parent_id
          where up.depth < 6)
      select id, kind, name_en, name_hi, depth from up order by depth desc`.execute(db);
    if (inside && !above.length) throw new AppError("NOT_FOUND");
    // A state or district would count most of the table, and says little.
    const { rows } = await sql<Step & { properties: number | null }>`
      select l.id, l.kind, l.name_en, l.name_hi, case when l.kind in ('city', 'locality') then
        (select count(*)::int from search_row s where s.places && array[l.id]) end as properties
      from locality l where l.parent_id is not distinct from ${inside ?? null}::uuid and l.merged_into is null
      order by l.name_en, l.id limit 2000`.execute(db);
    reply.header("cache-control", "public, max-age=300");
    return { above: above.map(({ depth: _depth, ...place }) => place), items: rows };
  });

  /** What others in this city called their colony, society or sector. */
  app.get("/localities/:id/areas", { config: { reads: "typing" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { q } = z.object({ q: z.string().trim().min(1).max(80) }).parse(request.query);
    const sounds = soundsOf(q).filter((sound) => sound.length > 1);
    const { rows } = await sql<{ name: string; keys: string }>`
      with town as (select coalesce(
          (select c.id from locality c where c.id = l.parent_id and c.kind = 'city'), l.id) as id
        from locality l where l.id = ${id})
      select name, max(keys) as keys from (
        select l.name_en as name, l.search_keys as keys, 1000 as used from locality l, town
          where l.parent_id = town.id and l.merged_into is null
        union all select p.area_name, '', count(*)::int from property p, town
          where p.area_name is not null
            and p.locality_id in (select l.id from locality l where town.id in (l.id, l.parent_id))
            and exists (select 1 from offer o where o.property_id = p.id and o.status = 'live')
          group by p.area_name
      ) found group by name order by sum(used) desc, name limit 3000`.execute(db);
    reply.header("cache-control", "public, max-age=60");
    const starts = plain(q).toLowerCase();
    const fits = rows.filter(
      ({ name, keys }) =>
        name.toLowerCase().includes(starts) ||
        [...keys.split(" "), ...soundsOf(name)].some((key) => sounds.some((sound) => key.startsWith(sound))),
    );
    return { items: fits.slice(0, 8).map(({ name }) => name) };
  });

  app.get("/localities/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const place = await db
      .selectFrom("locality")
      .where("id", "=", id)
      .select(PLACE)
      .select(["latitude", "longitude", "radiusKm", "mergedInto"])
      .executeTakeFirst();
    if (!place) throw new AppError("NOT_FOUND");
    const { mergedInto, ...shown } = place;
    if (mergedInto) return { movedTo: mergedInto };
    const [named] = await told(db, [shown]);
    const around = await db
      .selectFrom("cityAround")
      .innerJoin("locality", "locality.id", "cityAround.placeId")
      .where("cityId", "=", id)
      .select(["locality.id", "locality.nameEn", "locality.nameHi"])
      .orderBy("nameEn")
      .execute();
    return { ...named!, around, live: await countIn(db, id) };
  });

  /** Asking prices only. Months with too few records are left out, not guessed. */
  app.get("/localities/:id/prices", async (request) => {
    const { id } = idParam.parse(request.params);
    const items = await db
      .selectFrom("localityPrice")
      .where("localityId", "=", id)
      .where("recordCount", ">=", settings.trendMinimumRecords)
      .select(["month", "type", "intent", "recordCount", "medianPaisePerSqft"])
      .orderBy("month")
      .execute();
    const registered = switches.registeredPrices ? await registeredPrices(db, { localityId: id }) : undefined;
    return { items, minimumRecords: settings.trendMinimumRecords, basis: "asking", registered };
  });

  /** Asked before a map of the supplier is opened, because each one costs. */
  app.post("/map-loads", { config: { who: "anyone" } }, async (request) => ({
    open: await countMap(db, addressOf(request)),
  }));

  app.get("/states", async () => {
    const rows = await db
      .selectFrom("stateRuleSet")
      .distinctOn("stateCode")
      .where("effectiveFrom", "<=", sql<string>`(now() at time zone 'Asia/Kolkata')::date`)
      .orderBy("stateCode")
      .orderBy("version", "desc")
      .select(["stateCode", "openToPublic", "rules", "sources", "effectiveFrom", "version"])
      .execute();
    return { items: rows.map((row) => ({ ...row, rules: stateRules.parse(row.rules) })) };
  });

  app.post("/states/:code/interest", async (request, reply) => {
    const { code } = z.object({ code: z.string().regex(/^[A-Z]{2}$/) }).parse(request.params);
    await change(request, (trx, person) =>
      trx
        .insertInto("stateInterest")
        .values({ accountId: person.id, stateCode: code })
        .onConflict((conflict) => conflict.doNothing())
        .execute(),
    );
    return reply.status(204).send();
  });
}
