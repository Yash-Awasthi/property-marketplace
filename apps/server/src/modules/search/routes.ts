import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { type Db, type RawBuilder, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { filtersOff, settings } from "../../settings.ts";
import { advertFor } from "../commerce.ts";
import { facetCounts } from "./facets.ts";
import { and, conditions, FACETS, type Filters, filters, number, source } from "./filters.ts";
import { count, countOf, search } from "./query.ts";
import { fromRows, rowMap } from "./rows.ts";
import { findNamed, understand } from "./words.ts";

/** A filter that is switched off changes nothing, so an old link still works. */
function read(query: unknown): Filters {
  const input = filters.parse(query);
  for (const facet of FACETS) if (filtersOff.has(facet)) delete input[facet];
  return input;
}

const EMPTY = { sort: undefined, within: undefined, intent: undefined };

interface Group {
  latitude: number;
  longitude: number;
  count: number;
  low: number;
  id: string | null;
  exact: boolean;
  west: number;
  south: number;
  east: number;
  north: number;
}

/** When nothing fits, names the one filter that removes the most. */
async function whatToRelax(db: Db, input: Filters) {
  const set = Object.keys(input).filter((key) => !(key in EMPTY) && input[key as keyof Filters] !== undefined);
  if (!set.length) return null;
  const rows = await fromRows(db);
  // One statement, in which every count stops early and can use the indexes of the filters that are left.
  const counts = set.map(
    (key, at) => sql`(${countOf({ ...input, [key]: undefined }, rows)}) as ${sql.raw(`without${at}`)}`,
  );
  const query = sql<Record<string, number>>`select ${sql.join(counts)}`;
  const found = (await asSystem(() => query.execute(db))).rows[0]!;
  const tries = set.map((filter, at) => ({ filter, results: found[`without${at}`]! }));
  return tries.sort((a, b) => b.results - a.results)[0]!;
}

/** In the order in which they narrow a long list most. */
const NARROWING = ["locality", "maxPrice", "type", "bedrooms", "minArea"] as const;

/** A grid of squares of about 64 screen pixels, made coarser until the area has no more squares than points allowed. */
function squareSize(zoom: number, { box, shape }: Filters) {
  const xs = shape?.map(([x]) => x) ?? [];
  const ys = shape?.map(([, y]) => y) ?? [];
  const [west, south, east, north] = [
    Math.max(box?.[0] ?? -180, ...(shape ? [Math.min(...xs)] : [])),
    Math.max(box?.[1] ?? -90, ...(shape ? [Math.min(...ys)] : [])),
    Math.min(box?.[2] ?? 180, ...(shape ? [Math.max(...xs)] : [])),
    Math.min(box?.[3] ?? 90, ...(shape ? [Math.max(...ys)] : [])),
  ] as const;
  const squares = (size: number) =>
    (Math.floor(east / size) - Math.floor(west / size) + 1) * (Math.floor(north / size) - Math.floor(south / size) + 1);
  let size = 360 / 2 ** (Math.round(zoom) + 2);
  while (squares(size) > settings.mapPoints) size *= 2;
  return size;
}

export function routes(app: FastifyInstance) {
  const { db } = app;
  const most = settings.searchMost;

  app.get("/search", async (request) => {
    const {
      limit: take,
      after,
      ...rest
    } = z
      .looseObject({ limit: number.int().min(1).max(50).default(20), after: number.int().min(0).max(most).default(0) })
      .parse(request.query);
    const input = read(rest);
    const counted = count(db, input);
    const [items, total, advert] = await Promise.all([
      search(db, input, Math.min(take, most - after), after, [], undefined, counted),
      counted,
      after === 0 ? advertFor(db, { from: source(), where: and(conditions(input)), localities: input.locality }) : null,
    ]);
    const more = total > most;
    return {
      items,
      total: Math.min(total, most),
      // True: there are more than `most`, and the rest cannot be reached without a narrower search.
      more,
      most,
      suggest: more ? (NARROWING.find((key) => input[key] === undefined) ?? null) : null,
      next: after + items.length < Math.min(total, most) ? after + items.length : null,
      // Kept apart from the results, never counted with them.
      advert,
      relax: total === 0 ? await whatToRelax(db, input) : null,
    };
  });

  /** How many results each choice of the further filters would give. */
  app.get("/search/facets", { config: { reads: "search" } }, async (request) => ({
    counts: await facetCounts(db, read(request.query)),
    most,
  }));

  /** How a search written in words is understood, as filters that the caller then sends. */
  app.get("/search/words", { config: { reads: "search" } }, async (request) => {
    const { q } = z.strictObject({ q: z.string().trim().max(200) }).parse(request.query);
    return { filters: await understand(q, findNamed(db)) };
  });

  app.get("/search/map", async (request) => {
    const { zoom, ...rest } = z.looseObject({ zoom: number.min(3).max(22) }).parse(request.query);
    const input = read(rest);
    if (!input.box && !input.shape) {
      throw new AppError("BAD_REQUEST", {
        fields: { box: "Send the visible area" },
        problems: { box: { code: "area_needed" } },
      });
    }
    const size = squareSize(zoom, input);
    const live = sql`
      select avg(latitude) as latitude, avg(longitude) as longitude, count(*)::int as count, min(low) as low,
        case when count(*) = 1 then min(id::text) end as id, bool_and(exact) as exact,
        min(longitude) as west, min(latitude) as south, max(longitude) as east, max(latitude) as north
      from (
        select p.id, min(seen.latitude) as latitude, min(seen.longitude) as longitude, bool_and(seen.exact) as exact,
          min(o.price_paise) as low
        from ${source()}
        where ${and(conditions(input))}
        group by p.id
      ) found
      group by floor(longitude / ${size}), floor(latitude / ${size})`;
    const query = (await fromRows(db)) ? rowMap(input, Math.round(Math.log2(360 / size))) : live;
    const { rows } = await asSystem(() => (query as RawBuilder<Group>).execute(db));
    // The area that holds what was counted, which a link to the list can ask for. These points are public.
    const items = rows.map(({ west, south, east, north, ...group }) => ({
      ...group,
      box: [west - 1e-5, south - 1e-5, east + 1e-5, north + 1e-5].map((side) => side.toFixed(5)).join(","),
    }));
    return { items };
  });
}
