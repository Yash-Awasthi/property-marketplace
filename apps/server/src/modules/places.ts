import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, sql } from "../db.ts";
import { districtHi } from "../districts.ts";
import { AppError } from "../errors.ts";
import { change, idParam } from "../http.ts";
import { addressOf, countMap } from "../limits.ts";
import { holdsProperties } from "../matching.ts";
import { plain, soundKey } from "../names.ts";
import { registeredPrices } from "../registered-prices.ts";
import { settings, switches } from "../settings.ts";
import { stateRules } from "../state-rules.ts";
import { fromRows } from "./search.ts";

/** A place and everything inside it: a city has its localities, a district its cities. */
export const insideOf = (...ids: string[]) => sql<string>`(with recursive inside(id) as (
  select unnest(${ids}::uuid[]) union select l.id from locality l join inside i on l.parent_id = i.id) select id from inside)`;

/** How many public properties lie in a place, for sale and to rent. */
async function countIn(db: Db, id: string): Promise<Record<string, number>> {
  const counts = (await fromRows(db))
    ? sql<{ intent: string; properties: number }>`
        select intent, count(*)::int as properties from search_row where places && ${[id]}::uuid[] group by intent`
    : sql<{ intent: string; properties: number }>`
        select o.intent, count(distinct p.id)::int as properties from offer o join property p on p.id = o.property_id
        where o.status = 'live' and p.locality_id in ${insideOf(id)} group by o.intent`;
  const { rows } = await counts.execute(db);
  return Object.fromEntries(rows.map((row) => [row.intent, row.properties]));
}

/** Exact names first, then the start of a name, then the same sound, then what only resembles it. */
function placeSearch(q: string) {
  const text = plain(q).toLowerCase();
  const sound = soundKey(q);
  const starts = `${text.replace(/[\\%_]/g, "\\$&")}%`;
  // Each branch can use an index. Two sounds are too few for one unless they start a word.
  const sounding =
    sound.length > 2
      ? [sql<boolean>`search_keys like ${`%${sound}%`}`, sql<boolean>`${sound} <% search_keys`]
      : sound.length > 1
        ? [sql<boolean>`search_keys like ${`${sound}%`}`, sql<boolean>`search_keys like ${`% ${sound}%`}`]
        : [];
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
    when ${sound} <> '' and ' ' || search_keys || ' ' like ${`% ${sound} %`} then 2
    when ${sound} <> '' and ' ' || search_keys like ${`% ${sound}%`} then 3
    else 4 end`;
  const size = sql`case kind when 'city' then 0 when 'locality' then 1 when 'district' then 2 else 3 end`;
  const likeness = sql`greatest(similarity(name_en, ${text}), similarity(coalesce(name_hi, ''), ${text}),
    word_similarity(${sound}, search_keys))`;
  return { matches, tier, size, likeness };
}

export async function places(app: FastifyInstance) {
  const { db } = app;

  app.get("/localities", async (request, reply) => {
    const { q, state, listing } = z
      .object({
        q: z.string().trim().min(2).max(80),
        state: z.string().length(2).optional(),
        /** For a listing: only the places a property can lie in. */
        listing: z.literal("1").optional(),
      })
      .parse(request.query);
    const { matches, tier, size, likeness } = placeSearch(q);
    const items = await db
      .selectFrom("locality")
      .$if(state !== undefined, (query) => query.where("stateCode", "=", state!))
      .$if(listing !== undefined, (query) => query.where(holdsProperties))
      .where((eb) => eb.or(matches))
      .select(["id", "kind", "parentId", "nameEn", "nameHi", "district", "tehsil", "stateCode"])
      .select(["latitude", "longitude"])
      .orderBy(tier)
      .orderBy(size)
      .orderBy(likeness, "desc")
      .orderBy("nameEn")
      .limit(10)
      .execute();
    // The same for everybody, and asked again with each letter that is typed and taken back.
    reply.header("cache-control", "public, max-age=60");
    const named = items.map(async (item) => ({
      ...item,
      districtHi: await districtHi(db, item.stateCode, item.district),
    }));
    return { items: await Promise.all(named) };
  });

  app.get("/localities/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const place = await db
      .selectFrom("locality")
      .where("id", "=", id)
      .select(["id", "kind", "parentId", "nameEn", "nameHi", "district", "tehsil", "stateCode"])
      .select(["latitude", "longitude", "radiusKm"])
      .executeTakeFirst();
    if (!place) throw new AppError("NOT_FOUND");
    const live = await countIn(db, id);
    return { ...place, districtHi: await districtHi(db, place.stateCode, place.district), live };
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
