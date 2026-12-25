import { z } from "zod";
import { type RawBuilder, sql } from "../../db.ts";
import { areaSqft, isSimple, type Point, polygonText, SQFT } from "../../geo.ts";
import { PROPERTY_TYPES } from "../../matching.ts";
import { plain, soundKey } from "../../names.ts";
import { switches } from "../../settings.ts";
import { insideOf } from "../places.ts";

export const number = z.coerce.number<string>();
export const list = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(item));

/** The limits of a pin, as the table of properties has them. */
const INDIA = { west: 68, south: 6, east: 98, north: 38 };
/** About the size of a large district. */
export const MOST_SHAPE_KM2 = 10_000;
const CORNERS = { least: 3, most: 100 };

function refuse(ctx: z.RefinementCtx, code: string, message: string, values?: Record<string, number>): never {
  ctx.addIssue({ code: "custom", message, params: { code, ...(values && { values }) } });
  return z.NEVER;
}

const numbers = (text: string) => text.split(",").map((part) => (part.trim() ? Number(part) : Number.NaN));
const inIndia = ([lng, lat]: Point) =>
  lng >= INDIA.west && lng <= INDIA.east && lat >= INDIA.south && lat <= INDIA.north;

/** west,south,east,north. A view wider than the country is cut to it. */
const box = z.string().transform((value, ctx): [number, number, number, number] => {
  const sides = numbers(value);
  const [west, south, east, north] = sides as [number, number, number, number];
  const onEarth = Math.abs(west) <= 360 && Math.abs(east) <= 360 && Math.abs(south) <= 90 && Math.abs(north) <= 90;
  if (sides.length !== 4 || !onEarth || !(west < east && south < north)) {
    return refuse(ctx, "wrong", "Send west, south, east and north");
  }
  if (west > INDIA.east || east < INDIA.west || south > INDIA.north || north < INDIA.south) {
    return refuse(ctx, "outside_india", "This place is outside India");
  }
  return [
    Math.max(west, INDIA.west),
    Math.max(south, INDIA.south),
    Math.min(east, INDIA.east),
    Math.min(north, INDIA.north),
  ];
});

/** lng,lat;lng,lat;... as drawn on the map */
const shape = z
  .string()
  .max(4000)
  .transform((value, ctx): Point[] => {
    const pairs = value.split(";").map(numbers);
    if (pairs.some((pair) => pair.length !== 2 || !pair.every(Number.isFinite))) {
      return refuse(ctx, "wrong", "Send the corners as longitude,latitude");
    }
    const ring = pairs as Point[];
    if (ring.length < CORNERS.least) return refuse(ctx, "too_few", "Draw more corners", { least: CORNERS.least });
    if (ring.length > CORNERS.most) return refuse(ctx, "too_many", "Draw fewer corners", { most: CORNERS.most });
    if (!ring.every(inIndia)) return refuse(ctx, "outside_india", "This place is outside India");
    if (!isSimple(ring)) return refuse(ctx, "boundary_crossed", "The drawn lines cross");
    if (areaSqft(ring) / SQFT.sqm / 1e6 > MOST_SHAPE_KM2) return refuse(ctx, "area_too_big", "Draw a smaller area");
    return ring;
  });

const place = z.string().transform((value, ctx): Point => {
  const point = numbers(value);
  if (point.length !== 2 || !point.every(Number.isFinite)) return refuse(ctx, "wrong", "Send longitude,latitude");
  if (!inIndia(point as Point)) return refuse(ctx, "outside_india", "This place is outside India");
  return point as Point;
});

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
  /** Every word must be among the names of the property: address, project, places and builders. */
  words: z.string().trim().max(200).optional(),
  box: box.optional(),
  shape: shape.optional(),
  /** Within this many kilometres of a chosen place such as an office. */
  near: place.optional(),
  within: number.positive().max(100).default(5),
  sort: z.enum(["best", "newest", "price_low", "price_high", "area_low", "area_high"]).default("best"),
});
export type Filters = z.infer<typeof filters>;

export const and = (parts: RawBuilder<unknown>[]) => sql.join(parts, sql` and `);

export const splitWords = (text: string) =>
  plain(text)
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

/** Each typed word as `search_row.words` may hold it: as written, or by its sound. */
export const spellings = (text: string): string[][] =>
  splitWords(text)
    .slice(0, 12)
    .map((word) => {
      const sound = soundKey(word);
      return sound.length > 1 ? [word, `~${sound}`] : [word];
    });

/**
 * Offers `o` of properties `p`, with `seen`: the place the public may see. It is the rule of
 * `visibility.ts` for many rows at once, so that no filter or map tells where a hidden pin is.
 */
export const source = () => sql`offer o join property p on p.id = o.property_id
  cross join lateral (
    select s.exact, case when s.exact then p.latitude else c.latitude end as latitude,
      case when s.exact then p.longitude else c.longitude end as longitude
    from locality c cross join lateral (
      select ${switches.exactPin}::boolean and exists (
        select 1 from offer a where a.property_id = p.id and a.status = 'live' and a.public_place_agreed_at is not null
      ) as exact
    ) s
    where c.id = p.locality_id
  ) seen`;

/** Half of the width and height, in degrees, of the circle around a chosen place. */
export function reach([lng, lat]: Point, kilometres: number) {
  const reachLat = kilometres / 111.2;
  return { lng, lat, reachLat, reachLng: reachLat / Math.cos((lat * Math.PI) / 180) };
}

/** For a query over `source()`. */
export function conditions(input: Partial<Filters> & { intent: Filters["intent"] }): RawBuilder<unknown>[] {
  const parts: RawBuilder<unknown>[] = [
    sql`o.status = 'live'`,
    sql`o.intent = ${input.intent}::offer_intent`,
    sql`p.status <> 'merged'`,
  ];
  const shown = sql`point(seen.longitude, seen.latitude)`;
  if (input.type?.length) parts.push(sql`p.type = any(${input.type}::property_type[])`);
  if (input.locality?.length) parts.push(sql`p.locality_id in ${insideOf(...input.locality)}`);
  if (input.minPrice !== undefined) parts.push(sql`o.price_paise >= ${input.minPrice}`);
  if (input.maxPrice !== undefined) parts.push(sql`o.price_paise <= ${input.maxPrice}`);
  if (input.minArea !== undefined) parts.push(sql`p.area_sqft >= ${input.minArea}`);
  if (input.maxArea !== undefined) parts.push(sql`p.area_sqft <= ${input.maxArea}`);
  if (input.bedrooms !== undefined) parts.push(sql`p.bedrooms >= ${input.bedrooms}`);
  if (input.seller) parts.push(sql`o.seller_role = ${input.seller}::seller_role`);
  const words = spellings(input.words ?? "");
  // The words of a property are only in its prepared row, also when everything else is read live.
  if (words.length) {
    parts.push(sql`exists (select 1 from search_row w where w.property_id = p.id and w.intent = o.intent
      and ${and(words.map((any) => sql`w.words && ${any}::text[]`))})`);
  }
  if (input.box) {
    const [west, south, east, north] = input.box;
    parts.push(sql`${shown} <@ box(point(${west}, ${south}), point(${east}, ${north}))`);
  }
  if (input.shape) parts.push(sql`${shown} <@ ${polygonText(input.shape)}::polygon`);
  if (input.near) {
    const { lng, lat, reachLng, reachLat } = reach(input.near, input.within ?? 5);
    parts.push(sql`((seen.longitude - ${lng}) / ${reachLng}) ^ 2 + ((seen.latitude - ${lat}) / ${reachLat}) ^ 2 <= 1`);
  }
  return parts;
}
