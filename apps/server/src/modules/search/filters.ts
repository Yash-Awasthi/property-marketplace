import { z } from "zod";
import { type RawBuilder, sql } from "../../db.ts";
import { areaSqft, isSimple, type Point, polygonText, SQFT } from "../../geo.ts";
import { PROPERTY_TYPES } from "../../matching.ts";
import { plain, soundsOf } from "../../names.ts";
import { switches } from "../../settings.ts";
import { chosenPlaces, insideAny } from "../places.ts";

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

/**
 * The choices of each filter, in the order they are shown. Never religion, caste, food or who may live there. A
 * paying guest house for women or for men is the one exception, and it waits behind a switch.
 */
export const CHOICES = {
  beds: ["1", "2", "3", "4", "5"],
  bathrooms: ["1", "2", "3", "4"],
  furnishing: ["none", "part", "full"],
  floor: ["ground", "low", "middle", "high"],
  age: ["1", "5", "10", "20"],
  parking: ["1"],
  facing: ["n", "ne", "e", "se", "s", "sw", "w", "nw"],
  stage: ["ready", "building"],
  since: ["1", "7", "30"],
  seen: ["1"],
  noBrokerage: ["1"],
  sharing: ["1", "2", "3"],
  meals: ["1"],
  forWhom: ["women", "men", "everyone"],
} as const;
/** Of paying guest houses only. */
export const OF_PG: Facet[] = ["sharing", "meals", "forWhom"];
/** The filters that take several choices. */
export const SEVERAL: Facet[] = ["beds", "furnishing", "floor", "facing", "sharing", "forWhom"];
export type Facet = keyof typeof CHOICES;
export const FACETS = Object.keys(CHOICES) as Facet[];

/** The web address of a search holds exactly these, so a copied link shows the same search. */
export const filters = z.strictObject({
  intent: z.enum(["sale", "rent"]).default("sale"),
  type: list(z.enum(PROPERTY_TYPES)).optional(),
  locality: list(z.uuid()).optional(),
  /** With the places that people of a chosen city also mean, such as Birgaon for Raipur. */
  around: z.literal("1").optional(),
  minPrice: number.int().min(0).optional(),
  maxPrice: number.int().min(1).optional(),
  minArea: number.positive().optional(),
  maxArea: number.positive().optional(),
  bedrooms: number.int().min(0).max(50).optional(),
  seller: z.enum(["owner", "representative", "broker", "builder"]).optional(),
  /** Exactly so many bedrooms. The last one means so many or more. */
  beds: list(z.enum(CHOICES.beds)).optional(),
  /** At least so many. */
  bathrooms: z.enum(CHOICES.bathrooms).optional(),
  furnishing: list(z.enum(CHOICES.furnishing)).optional(),
  floor: list(z.enum(CHOICES.floor)).optional(),
  /** Built within the last so many years. */
  age: z.enum(CHOICES.age).optional(),
  parking: z.enum(CHOICES.parking).optional(),
  facing: list(z.enum(CHOICES.facing)).optional(),
  stage: z.enum(CHOICES.stage).optional(),
  /** Offered for the first time within the last so many days. */
  since: z.enum(CHOICES.since).optional(),
  /** Our own staff saw the place, or a live video of it. */
  seen: z.enum(CHOICES.seen).optional(),
  noBrokerage: z.enum(CHOICES.noBrokerage).optional(),
  /** People in one room, with a free bed. The last one means so many or more. */
  sharing: list(z.enum(CHOICES.sharing)).optional(),
  meals: z.enum(CHOICES.meals).optional(),
  forWhom: list(z.enum(CHOICES.forWhom)).optional(),
  /** Every word must be among the names of the property: address, project, places and builders. */
  words: z.string().trim().max(200).optional(),
  box: box.optional(),
  shape: shape.optional(),
  /** Within this many kilometres of a chosen place such as an office. */
  near: place.optional(),
  within: number.positive().max(100).default(5),
  sort: z.enum(["best", "newest", "price_low", "price_high", "area_low", "area_high", "views"]).default("best"),
});
export type Filters = z.infer<typeof filters> & {
  /** How many of the typed words a property may lack. Set by the program, never by the address. */
  lacking?: number;
};

export const and = (parts: RawBuilder<unknown>[]) => sql.join(parts, sql` and `);

export const splitWords = (text: string) =>
  plain(text)
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

/**
 * Each typed word as `search_row.words` holds it: by its sound, or as written where it has none. A row holds the
 * sound of every word it holds, so asking for the written word too would find nothing more. It would only make
 * the database expect twice as many rows and choose a slow way to them. A word with two sounds is met by either.
 */
export const spellings = (text: string): string[][] =>
  splitWords(text)
    .slice(0, 12)
    .map((word) => {
      const sounds = soundsOf(word).filter((sound) => sound.length > 1);
      return sounds.length ? sounds.map((sound) => `~${sound}`) : [word];
    });

/** What the column with the words of a property must hold. */
export function wordConditions(text: string, column: RawBuilder<unknown>, lacking = 0): RawBuilder<unknown>[] {
  const words = spellings(text);
  if (lacking) {
    const met = words.map((word) => sql`(${column} && ${word}::text[])::int`);
    // The first part finds the rows by their index, the second counts.
    return [sql`${column} && ${words.flat()}::text[]`, sql`${sql.join(met, sql` + `)} >= ${words.length - lacking}`];
  }
  const single = words.filter((word) => word.length === 1).flat();
  return [
    ...(single.length ? [sql`${column} @> ${single}::text[]`] : []),
    ...words.filter((word) => word.length > 1).map((word) => sql`${column} && ${word}::text[]`),
  ];
}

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
    where c.id = coalesce(p.area_id, p.locality_id)
  ) seen`;

/** Our staff stood there or saw it live. As the check counts in the order. */
export const seenByStaff = (property: string) => sql`(
  exists (select 1 from property v where v.id = ${sql.ref(property)} and v.location_from = 'site_visit')
  or exists (select 1 from offer v join site_visit c on c.offer_id = v.id where v.property_id = ${sql.ref(property)}
    and v.status = 'live' and c.result = 'passed' and (c.expires_at is null or c.expires_at > now()))
  or exists (select 1 from offer v join live_video_check c on c.offer_id = v.id where v.property_id = ${sql.ref(property)}
    and v.status = 'live' and c.result = 'passed' and (c.expires_at is null or c.expires_at > now())))`;

/** What a property must be like, over columns that the live query and the prepared rows both have. */
interface Seen {
  marks: RawBuilder<unknown>;
  type: RawBuilder<unknown>;
  builtYear: RawBuilder<unknown>;
  readyBy: RawBuilder<unknown>;
  latest: RawBuilder<unknown>;
  byStaff: RawBuilder<unknown>;
}

/** The conditions of the filters of `CHOICES`, by name. Without brokerage is asked of single offers, so not here. */
export function facetConditions(input: Partial<Filters>, seen: Seen): Partial<Record<Facet, RawBuilder<unknown>>> {
  const found: Partial<Record<Facet, RawBuilder<unknown>>> = {};
  const any = (facet: Facet, mark: string, values: readonly string[] | undefined) => {
    if (values?.length) found[facet] = sql`${seen.marks} && ${values.map((value) => `${mark}:${value}`)}::text[]`;
  };
  any("beds", "bed", input.beds);
  any("furnishing", "furnishing", input.furnishing);
  any("floor", "floor", input.floor);
  any("facing", "facing", input.facing);
  any("sharing", "share", input.sharing);
  any("forWhom", "for", input.forWhom);
  if (input.meals) found.meals = sql`${seen.marks} @> '{meals}'::text[]`;
  if (input.bathrooms) any("bathrooms", "bath", [input.bathrooms]);
  if (input.parking) found.parking = sql`${seen.marks} @> '{parking}'::text[]`;
  if (input.seen) found.seen = seen.byStaff;
  if (input.age) {
    found.age = sql`${seen.builtYear} >= extract(year from current_date)::int - ${Number(input.age)}::int`;
  }
  if (input.since) found.since = sql`${seen.latest} >= current_date - ${Number(input.since)}::int`;
  if (input.stage === "building") found.stage = sql`${seen.readyBy} > current_date`;
  // Land is never built, and a project without a date does not say.
  if (input.stage === "ready") {
    found.stage = sql`(${seen.readyBy} <= current_date
      or (${seen.readyBy} is null and ${seen.type} in ('home', 'flat', 'building', 'commercial_unit')))`;
  }
  return found;
}

/** Half of the width and height, in degrees, of the circle around a chosen place. */
export function reach([lng, lat]: Point, kilometres: number) {
  const reachLat = kilometres / 111.2;
  return { lng, lat, reachLat, reachLng: reachLat / Math.cos((lat * Math.PI) / 180) };
}

/** A bed is not a home: without a chosen type, paying guest houses do not stand among flats. */
export const chosenType = (types: Filters["type"], column: RawBuilder<unknown>) =>
  types?.length ? sql`${column} = any(${types}::property_type[])` : sql`${column} <> 'pg'`;

/** For a query over `source()`. `every`: of all types, for the prepared rows. */
export function conditions(
  input: Partial<Filters> & { intent: Filters["intent"] },
  every = false,
): RawBuilder<unknown>[] {
  const parts: RawBuilder<unknown>[] = [
    sql`o.status = 'live'`,
    sql`o.intent = ${input.intent}::offer_intent`,
    sql`p.status <> 'merged'`,
  ];
  const shown = sql`point(seen.longitude, seen.latitude)`;
  if (!every) parts.push(chosenType(input.type, sql`p.type`));
  if (input.locality?.length) {
    const wanted = insideAny(chosenPlaces(input.locality, input.around));
    parts.push(sql`(p.locality_id in ${wanted} or p.area_id in ${wanted})`);
  }
  if (input.minPrice !== undefined) parts.push(sql`o.price_paise >= ${input.minPrice}`);
  if (input.maxPrice !== undefined) parts.push(sql`o.price_paise <= ${input.maxPrice}`);
  if (input.minArea !== undefined) parts.push(sql`p.area_sqft >= ${input.minArea}`);
  if (input.maxArea !== undefined) parts.push(sql`p.area_sqft <= ${input.maxArea}`);
  if (input.bedrooms !== undefined) parts.push(sql`p.bedrooms >= ${input.bedrooms}`);
  if (input.seller) parts.push(sql`o.seller_role = ${input.seller}::seller_role`);
  if (input.noBrokerage) parts.push(sql`o.brokerage_paise = 0`);
  parts.push(
    ...Object.values(
      facetConditions(input, {
        marks: sql`(property_marks(p.bedrooms, p.details) || room_marks(p.id))`,
        type: sql`p.type`,
        builtYear: sql`(p.details ->> 'builtYear')::int`,
        readyBy: sql`(p.details ->> 'readyBy')::date`,
        latest: sql`(select max(n.published_at) from offer n where n.property_id = p.id and n.intent = o.intent and n.status = 'live')`,
        byStaff: seenByStaff("p.id"),
      }),
    ),
  );
  const words = wordConditions(input.words ?? "", sql`w.words`, input.lacking);
  // The words of a property are only in its prepared row, also when everything else is read live.
  if (words.length) {
    parts.push(sql`exists (select 1 from search_row w where w.property_id = p.id and w.intent = o.intent
      and ${and(words)})`);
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
