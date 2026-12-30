import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { type Db, type RawBuilder, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { topOffers } from "../../fees.ts";
import { addressOf } from "../../limits.ts";
import { findPlace } from "../../place-finder.ts";
import { filtersOff, settings } from "../../settings.ts";
import { countTops, saveTopsRegularly } from "../../top-counts.ts";
import { isRobot } from "../../views.ts";
import { placesOf } from "../places.ts";
import { facetCounts } from "./facets.ts";
import { and, conditions, FACETS, type Filters, filters, number, source, spellings } from "./filters.ts";
import { count, search } from "./query.ts";
import { rowCount, rowMap } from "./rows.ts";
import { findNamed, NEAR_KM, understand } from "./words.ts";

/** A filter that is switched off changes nothing, so an old link or a saved search still works. */
export function read(query: unknown): Filters {
  const input = filters.parse(query);
  for (const facet of FACETS) if (filtersOff.has(facet)) delete input[facet];
  return input;
}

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

/** In the order in which they narrow a long list most. */
const NARROWING = ["locality", "maxPrice", "type", "bedrooms", "minArea"] as const;

/** When nothing fits, names the one of these filters that removes the most. */
async function whatToRelax(db: Db, input: Filters) {
  const set = NARROWING.filter((key) => input[key] !== undefined);
  if (!set.length) return null;
  // One statement, in which every count stops early and can use the indexes of the filters that are left.
  const counts = set.map((key, at) => sql`(${rowCount({ ...input, [key]: undefined })}) as ${sql.raw(`without${at}`)}`);
  const { rows } = await sql<Record<string, number>>`select ${sql.join(counts)}`.execute(db);
  const tries = set.map((filter, at) => ({ filter, results: rows[0]![`without${at}`]! }));
  return tries.sort((a, b) => b.results - a.results)[0]!;
}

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

/** Kept so that the rules can be improved: without the person, and without numbers that could be a phone. */
async function noteMiss(db: Db, said: string, rest: string, city: string | undefined) {
  const clean = (text: string) =>
    text
      .replace(/\p{N}[\p{N}\s-]{5,}\p{N}/gu, "#")
      .replace(/\S+@\S+/g, "#")
      .toLowerCase();
  await asSystem(() =>
    sql`insert into search_miss (said, rest, city_id)
      values (${clean(said)}, ${clean(rest)}, (select id from locality where id = ${city ?? null}))
      on conflict (day, said) do update set times = search_miss.times + 1`.execute(db),
  );
}

/** The cards above the results, each with the price and name of the seller it stands for. */
async function topOf(db: Db, input: Filters, agent: string | undefined) {
  const chosen = await topOffers(db, { from: source(), where: and(conditions(input)) });
  if (!chosen.length) return [];
  if (!isRobot(agent)) countTops(chosen.map((one) => one.offerId));
  const cards = await search(db, input, chosen.length, 0, [
    sql`s.property_id = any(${chosen.map((one) => one.propertyId)}::uuid[])`,
  ]);
  return chosen.flatMap(({ propertyId, pricePaise, ...one }) => {
    const card = cards.find((found) => found.id === propertyId);
    return card ? [{ ...card, ...one, low: pricePaise, high: pricePaise }] : [];
  });
}

/** When no property has all the typed words, the best few that lack only one of them. */
async function closeTo(db: Db, input: Filters) {
  if (spellings(input.words ?? "").length < 2) return [];
  return search(db, { ...input, lacking: 1 }, 10, 0);
}

export function routes(app: FastifyInstance) {
  const { db } = app;
  saveTopsRegularly(app);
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
    const [found, total, top] = await Promise.all([
      search(db, input, Math.min(take, most - after), after, [], counted),
      counted,
      after === 0 ? topOf(db, input, request.headers["user-agent"]) : [],
    ]);
    // Their order is the same with and without the places above, and nothing stands twice on a page.
    const items = found.filter((item) => !top.some((one) => one.id === item.id));
    const more = total > most;
    return {
      items,
      total: Math.min(total, most),
      // True: there are more than `most`, and the rest cannot be reached without a narrower search.
      more,
      most,
      suggest: more ? (NARROWING.find((key) => input[key] === undefined) ?? null) : null,
      next: after + found.length < Math.min(total, most) ? after + found.length : null,
      // Sponsored or suggested, kept apart from the results.
      top,
      relax: total === 0 ? await whatToRelax(db, input) : null,
      close: total === 0 ? await closeTo(db, input) : [],
    };
  });

  /** How many results each choice of the further filters would give. */
  app.get("/search/facets", { config: { reads: "search" } }, async (request) => ({
    counts: await facetCounts(db, read(request.query)),
    most,
  }));

  /** How a search written in words is understood, as filters that the caller then sends. */
  app.get("/search/words", { config: { reads: "search" } }, async (request) => {
    const { q, city } = z
      .strictObject({ q: z.string().trim().max(200), city: z.uuid().optional() })
      .parse(request.query);
    const { unknown, ...said } = await understand(q, findNamed(db), city);
    if (said.filters.words) await noteMiss(db, q, said.filters.words, city);
    const at = unknown && city ? await findPlace(db, unknown.name, city, addressOf(request)) : null;
    if (at) {
      Object.assign(said.filters, { near: at.join(","), within: String(NEAR_KM), words: unknown!.words || undefined });
      // The whole city would hide homes just outside it.
      if (said.filters.around) {
        delete said.filters.around;
        delete said.filters.locality;
      }
    }
    const places = await placesOf(db, [...new Set(said.choices.flatMap((choice) => choice.places))]);
    const choices = said.choices.map((choice) => ({
      ...choice,
      places: choice.places.flatMap((id) => places.get(id) ?? []),
    }));
    return { ...said, choices };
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
    const query = rowMap(input, Math.round(Math.log2(360 / size))) as RawBuilder<Group>;
    const { rows } = await query.execute(db);
    // The area that holds what was counted, which a link to the list can ask for. These points are public.
    const items = rows.map(({ west, south, east, north, ...group }) => ({
      ...group,
      box: [west - 1e-5, south - 1e-5, east + 1e-5, north + 1e-5].map((side) => side.toFixed(5)).join(","),
    }));
    return { items };
  });
}
