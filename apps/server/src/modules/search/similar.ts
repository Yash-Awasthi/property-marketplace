import type { FastifyInstance } from "fastify";
import { bySystem } from "../../acting.ts";
import { type Db, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { idParam } from "../../http.ts";
import { settings, switches } from "../../settings.ts";
import { shownProperty } from "../../visibility.ts";
import { filters } from "./filters.ts";
import { kilometres, type Result, search } from "./query.ts";

/** How far a home may differ and still be called similar. */
const SHARE = 0.3;
const REACH_KM = [5, 15];
const LOOK_AT = 40;

interface Wanted {
  id: string;
  type: string;
  localityId: string;
  areaSqft: number;
  bedrooms: number | null;
  nameEn: string;
  low: number | null;
  intent: "sale" | "rent";
}

const wantedOf = bySystem(async (db: Db, id: string): Promise<Wanted> => {
  const { rows } = await sql<Wanted>`
    select p.id, p.type, p.locality_id, p.area_sqft, p.bedrooms, l.name_en,
      coalesce(o.low, null) as low, coalesce(o.intent, last.intent, 'sale') as intent
    from property p join locality l on l.id = p.locality_id
    left join lateral (
      select intent, min(price_paise) as low from offer where property_id = p.id and status = 'live'
      group by intent order by intent = 'sale' desc limit 1
    ) o on true
    left join lateral (
      select intent from offer where property_id = p.id and published_at is not null order by updated_at desc limit 1
    ) last on true
    where p.id = ${id}`.execute(db);
  if (!rows[0]) throw new AppError("NOT_FOUND");
  return rows[0];
});

/** Signed difference in per cent, as a buyer would say it. */
const percent = (value: number, of: number) => Math.round((value / of - 1) * 100);

/**
 * Every part counts by how much it differs, and nothing else counts: not who sells, not whether they pay.
 * The parts a person reads are the ones that were measured.
 */
export function compared(
  home: Result,
  wanted: Wanted,
  centre: { latitude: number; longitude: number },
  within: number,
) {
  const km = kilometres([centre.longitude, centre.latitude], [home.longitude, home.latitude]);
  const far = Math.min(1, km / within);
  const area = Math.min(1, Math.abs(home.areaSqft / wanted.areaSqft - 1) / SHARE);
  const price = wanted.low === null ? 0 : Math.min(1, Math.abs(home.low / wanted.low - 1) / SHARE);
  const rooms =
    wanted.bedrooms === null || home.bedrooms === null ? 0 : Math.min(1, Math.abs(home.bedrooms - wanted.bedrooms) / 2);
  return {
    difference: 0.35 * far + 0.3 * price + 0.2 * area + 0.15 * rooms,
    why: {
      km: home.nameEn === wanted.nameEn ? 0 : Math.max(0.1, Math.round(km * 10) / 10),
      areaPercent: percent(home.areaSqft, wanted.areaSqft),
      pricePercent: wanted.low === null ? null : percent(home.low, wanted.low),
      sameBedrooms: wanted.bedrooms !== null && home.bedrooms === wanted.bedrooms,
    },
  };
}

/** Public homes like this one. It asks the search, so what the search hides is hidden here too. */
async function similarTo(db: Db, id: string) {
  const { centre } = await shownProperty(db, id);
  const wanted = await wantedOf(db, id);
  const about = (value: number) => ({
    least: String(Math.floor(value * (1 - SHARE))),
    most: String(Math.ceil(value * (1 + SHARE))),
  });
  const [area, price] = [about(wanted.areaSqft), wanted.low === null ? null : about(wanted.low)];
  for (const within of REACH_KM) {
    const input = filters.parse({
      intent: wanted.intent,
      type: wanted.type,
      near: `${centre.longitude},${centre.latitude}`,
      within: String(within),
      minArea: area.least,
      maxArea: area.most,
      ...(price && { minPrice: price.least, maxPrice: price.most }),
    });
    const found = (await search(db, input, LOOK_AT, 0)).filter((home) => home.id !== id);
    if (found.length < settings.similarHomes / 2 && within !== REACH_KM.at(-1)) continue;
    const items = found
      .map((home) => ({ ...home, ...compared(home, wanted, centre, within) }))
      .sort((a, b) => a.difference - b.difference || a.id.localeCompare(b.id))
      .slice(0, settings.similarHomes)
      .map(({ difference: _, ...home }) => home);
    return { intent: wanted.intent, items };
  }
  return { intent: wanted.intent, items: [] };
}

export function similar(app: FastifyInstance) {
  app.get("/properties/:id/similar", { config: { reads: "page" } }, async (request) => {
    if (!switches.similarHomes) return { intent: "sale", items: [] };
    const { id } = idParam.parse(request.params);
    return similarTo(app.db, id);
  });
}
