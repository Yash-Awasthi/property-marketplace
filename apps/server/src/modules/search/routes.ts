import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { settings } from "../../settings.ts";
import { pickAdvert } from "../commerce.ts";
import { and, conditions, type Filters, filters, number, source } from "./filters.ts";
import { count, search } from "./query.ts";

const EMPTY = { sort: undefined, within: undefined, intent: undefined };

/** When nothing fits, names the one filter that removes the most. */
async function whatToRelax(db: Db, input: Filters) {
  const set = Object.keys(input).filter((key) => !(key in EMPTY) && input[key as keyof Filters] !== undefined);
  const tries = await Promise.all(
    set.map(async (key) => ({ filter: key, results: await count(db, { ...input, [key]: undefined }) })),
  );
  return tries.sort((a, b) => b.results - a.results)[0] ?? null;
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
    const input = filters.parse(rest);
    const [items, total, advert] = await Promise.all([
      search(db, input, Math.min(take, most - after), after),
      count(db, input),
      after === 0 ? pickAdvert(db, input.intent, input.locality) : null,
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

  app.get("/search/map", async (request) => {
    const { zoom, ...rest } = z.looseObject({ zoom: number.min(3).max(22) }).parse(request.query);
    const input = filters.parse(rest);
    if (!input.box && !input.shape) {
      throw new AppError("BAD_REQUEST", {
        fields: { box: "Send the visible area" },
        problems: { box: { code: "area_needed" } },
      });
    }
    const size = squareSize(zoom, input);
    const { rows } = await sql<{
      latitude: number;
      longitude: number;
      count: number;
      low: number;
      id: string | null;
      exact: boolean;
    }>`
      select avg(latitude) as latitude, avg(longitude) as longitude, count(*)::int as count, min(low) as low,
        case when count(*) = 1 then min(id::text) end as id, bool_and(exact) as exact
      from (
        select p.id, min(seen.latitude) as latitude, min(seen.longitude) as longitude, bool_and(seen.exact) as exact,
          min(o.price_paise) as low
        from ${source()}
        where ${and(conditions(input))}
        group by p.id
      ) found
      group by floor(longitude / ${size}), floor(latitude / ${size})`.execute(db);
    return { items: rows };
  });
}
