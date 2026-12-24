import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { pickAdvert } from "../commerce.ts";
import { and, conditions, type Filters, filters, number } from "./filters.ts";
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

export function routes(app: FastifyInstance) {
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
}
