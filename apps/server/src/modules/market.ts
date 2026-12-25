import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, type RawBuilder, sql } from "../db.ts";
import { PROPERTY_TYPES } from "../matching.ts";
import { settings } from "../settings.ts";
import { askingRates, MINIMUM, QUARTILES, RATED } from "./insights.ts";
import { insideOf } from "./places.ts";
import { filters, fromRows, type Result, search } from "./search.ts";

// Nothing frozen or merged is featured. Type counts match the search they link to, which labels frozen ones.
const OPEN = sql`p.status = 'open'`;

/** One condition, as the live search asks it and as the prepared rows do. */
interface Extra {
  live: RawBuilder<unknown>;
  rows: RawBuilder<unknown>;
}

const newest = (
  db: Db,
  query: { intent?: "sale" | "rent"; type?: string; locality?: string },
  take: number,
  skip = 0,
  extra: Extra[] = [],
) =>
  search(
    db,
    filters.parse({ ...query, sort: "newest" }),
    take,
    skip,
    [OPEN, ...extra.map((one) => one.live)],
    [sql`not s.frozen`, ...extra.map((one) => one.rows)],
  );

const readyBy = (now: boolean): Extra => {
  const compare = sql.raw(now ? "<=" : ">");
  const live = sql`p.details ->> 'readyBy' ${compare} current_date::text`;
  return { live, rows: sql`exists (select 1 from property p where p.id = s.property_id and ${live})` };
};

/** Places with most properties, and how many there are of each type. Counts every row, so an answer serves a while. */
async function countAll(db: Db) {
  const rows = await fromRows(db);
  const found = rows
    ? sql`select places[1] as locality_id, count(distinct property_id)::int as count,
          min(low) filter (where intent = 'sale') as low
        from search_row where not frozen group by 1`
    : sql`select p.locality_id, count(distinct p.id)::int as count,
          min(o.price_paise) filter (where o.intent = 'sale') as low
        from offer o join property p on p.id = o.property_id where o.status = 'live' and ${OPEN} group by 1`;
  const types = rows
    ? sql<{ type: string; count: number }>`
        select type, count(*)::int as count from search_row where intent = 'sale' group by type`
    : sql<{ type: string; count: number }>`
        select p.type, count(distinct p.id)::int as count from offer o join property p on p.id = o.property_id
        where o.status = 'live' and o.intent = 'sale' and p.status <> 'merged' group by p.type`;
  return Promise.all([
    sql<{ id: string; nameEn: string; nameHi: string | null; count: number; low: number | null }>`
      select l.id, l.name_en, l.name_hi, f.count, f.low from (${found}) f join locality l on l.id = f.locality_id
      order by f.count desc, l.name_en limit 12`.execute(db),
    types.execute(db),
  ]);
}

async function asProjects(db: Db, cards: Result[]) {
  if (!cards.length) return [];
  const { rows } = await sql<{
    id: string;
    projectName: string | null;
    reraNumber: string | null;
    readyBy: string | null;
    totalUnits: number | null;
    builderId: string | null;
    builderName: string | null;
  }>`
    select p.id, p.project_name, p.details -> 'identity' ->> 'reraNumber' as rera_number, p.details ->> 'readyBy' as ready_by,
      (p.details ->> 'totalUnits')::int as total_units, b.id as builder_id, b.display_name as builder_name
    from property p left join lateral (
      select a.id, a.display_name from offer o join account a on a.id = o.seller_id
      where o.property_id = p.id and o.status = 'live' and o.seller_role = 'builder'
      order by o.published_at, o.id limit 1
    ) b on true
    where p.id = any(${cards.map((card) => card.id)}::uuid[])`.execute(db);
  const by = new Map(rows.map((row) => [row.id, row]));
  return cards.map((card) => {
    const { projectName, reraNumber, readyBy, totalUnits, builderId, builderName } = by.get(card.id)!;
    const builder = builderId ? { id: builderId, name: builderName! } : null;
    return { ...card, projectName, reraNumber, readyBy, totalUnits, builder };
  });
}

export async function market(app: FastifyInstance) {
  const { db } = app;

  let kept: { until: number; counts: ReturnType<typeof countAll> } | undefined;
  const featured = () => {
    const old = kept;
    if (old && old.until > Date.now()) return old.counts;
    const made = { until: Date.now() + settings.homeCountsSeconds * 1000, counts: countAll(db) };
    kept = made;
    made.counts.catch(() => {
      if (kept === made) kept = undefined;
    });
    if (!old) return made.counts;
    // Nobody waits for the new counts: the last ones are shown until they are there.
    kept = { ...made, counts: old.counts };
    made.counts.then(
      () => {
        kept = made;
      },
      () => {},
    );
    return old.counts;
  };

  app.get("/home", async () => {
    const [recent, rentals, projects, forSale, toRent, [localities, counts]] = await Promise.all([
      newest(db, { type: PROPERTY_TYPES.filter((type) => type !== "project").join(",") }, 8),
      newest(db, { intent: "rent", type: "home,flat" }, 4),
      newest(db, { type: "project" }, 4).then((cards) => asProjects(db, cards)),
      newest(db, { type: "commercial_unit,building" }, 2),
      newest(db, { intent: "rent", type: "commercial_unit,building" }, 2),
      featured(),
    ]);
    const types = PROPERTY_TYPES.map((type) => ({
      type,
      count: counts.rows.find((row) => row.type === type)?.count ?? 0,
    }));
    const commercial = [
      ...toRent.map((card) => ({ ...card, rent: true })),
      ...forSale.map((card) => ({ ...card, rent: false })),
    ];
    return { recent, rentals, projects, commercial, localities: localities.rows, types };
  });

  app.get("/projects", async (request) => {
    const { locality, ready, after } = z
      .strictObject({
        locality: z.uuid().optional(),
        ready: z.enum(["now", "later"]).optional(),
        after: z.coerce.number<string>().int().min(0).max(1000).default(0),
      })
      .parse(request.query);
    const extra = ready ? [readyBy(ready === "now")] : [];
    const cards = await newest(db, { type: "project", ...(locality && { locality }) }, 21, after, extra);
    return { items: await asProjects(db, cards.slice(0, 20)), more: cards.length > 20 };
  });

  app.get("/estimate", async (request) => {
    const { locality, type, intent, area } = z
      .strictObject({
        locality: z.uuid(),
        type: z.enum(RATED),
        intent: z.enum(["sale", "rent"]),
        area: z.coerce.number<string>().positive().max(100_000_000),
      })
      .parse(request.query);
    const { rows } = await sql<{ records: number; rates: number[] | null }>`
      select count(*)::int as records, ${QUARTILES} as rates from ${askingRates(intent)} r
      where r.type = ${type}::property_type and r.locality_id in ${insideOf(locality)}`.execute(db);
    const { records, rates } = rows[0]!;
    // Asking prices of whole properties of this area in square feet, not sale records.
    const meaning = { basis: "asking", unit: intent === "rent" ? "paise_per_month" : "paise", areaUnit: "sqft" };
    if (records < MINIMUM) return { records, low: null, middle: null, high: null, ...meaning };
    const [low, middle, high] = rates!.map((rate) => Math.round(rate * area));
    return { records, low, middle, high, ...meaning };
  });
}
