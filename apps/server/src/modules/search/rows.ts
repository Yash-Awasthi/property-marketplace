/**
 * The search over `search_row`.
 * A row holds the values over all offers of a property. They are also the values of a search as long as every
 * offer meets its price and seller filters; where only some do, the values are taken from those offers.
 */
import { type RawBuilder, sql } from "../../db.ts";
import { settings, switches } from "../../settings.ts";
import { chosenPlaces } from "../places.ts";
import { and, chosenType, type Filters, facetConditions, reach, wordConditions } from "./filters.ts";
import { FACTORS, FULL, settled } from "./order.ts";

export type Wanted = Partial<Filters> & { intent: Filters["intent"] };

/** The zoom of `search_row.square`. */
const DEEPEST = 24;
const MOST_SQUARES = 32;

/** Price, seller and brokerage have to be met by one offer as a whole. */
function offerFilter({ minPrice, maxPrice, seller, noBrokerage }: Wanted) {
  if (minPrice === undefined && maxPrice === undefined && !seller && !noBrokerage) return null;
  const rough: RawBuilder<unknown>[] = [];
  const one: RawBuilder<unknown>[] = [];
  const every: RawBuilder<unknown>[] = [];
  if (minPrice !== undefined) {
    rough.push(sql`s.high >= ${minPrice}`);
    one.push(sql`(e ->> 'price')::bigint >= ${minPrice}`);
    every.push(sql`s.low >= ${minPrice}`);
  }
  if (maxPrice !== undefined) {
    rough.push(sql`s.low <= ${maxPrice}`);
    one.push(sql`(e ->> 'price')::bigint <= ${maxPrice}`);
    every.push(sql`s.high <= ${maxPrice}`);
  }
  if (seller) {
    rough.push(sql`s.offers @> ${JSON.stringify([{ role: seller }])}::jsonb`);
    one.push(sql`e ->> 'role' = ${seller}`);
    every.push(sql`not jsonb_path_exists(s.offers, '$[*] ? (@.role != $r)', ${JSON.stringify({ r: seller })}::jsonb)`);
  }
  if (noBrokerage) {
    rough.push(sql`s.marks @> '{free}'::text[]`);
    one.push(sql`(e ->> 'free')::boolean`);
    every.push(sql`s.marks @> '{all_free}'::text[]`);
  }
  const meets = and(one);
  // The cheapest offer meets a highest price if any does, so nobody has to look into the offers.
  const cheapest = maxPrice !== undefined && minPrice === undefined && !seller && !noBrokerage;
  const offers = sql`from jsonb_array_elements(s.offers) e where ${meets}`;
  return {
    // With one seller the columns say everything about the one offer.
    some: and(cheapest ? rough : [...rough, sql`(s.sellers = 1 or exists (select 1 ${offers}))`]),
    cheapest,
    every: and(every),
    // Written as choices of columns, which the indexes of rows with several sellers can use.
    notEvery: sql`(${sql.join(
      every.map((part) => sql`not (${part})`),
      sql` or `,
    )})`,
    offers,
  };
}

/** What the filters of `CHOICES` look at in a row `s`. */
export const FACTS = {
  marks: sql`s.marks`,
  type: sql`s.type`,
  builtYear: sql`s.built_year`,
  readyBy: sql`s.ready_by`,
  latest: sql`s.latest`,
  byStaff: sql`s.marks @> '{seen}'::text[]`,
};

/** The column that holds the order of one kind of seller, when nothing but the kind has to be met by the offer. */
const orderOf = ({ seller, minPrice, maxPrice, noBrokerage, near, sort }: Partial<Filters>) =>
  seller && sort === "best" && !near && !noBrokerage && minPrice === undefined && maxPrice === undefined
    ? `s.order_${seller}`
    : null;

/**
 * Where a row `s` may be shown. With exact pins off it is the middle of its locality, at once and without a new
 * build of the rows.
 */
const position = () =>
  switches.exactPin
    ? {
        longitude: sql`s.longitude`,
        latitude: sql`s.latitude`,
        spot: sql`s.spot`,
        square: sql`s.square`,
        exact: sql`s.exact_place`,
        join: sql``,
      }
    : {
        longitude: sql`c.longitude`,
        latitude: sql`c.latitude`,
        spot: sql`point(c.longitude, c.latitude)`,
        square: sql`map_square(c.longitude, c.latitude)`,
        exact: sql`false`,
        join: sql` join locality c on c.id = s.places[1]`,
      };

/** Everything a row `s` must meet. With `inSquares` the rows come from the squares of the area already. */
export function rowConditions(input: Wanted, inSquares = false): RawBuilder<unknown>[] {
  const parts: RawBuilder<unknown>[] = [sql`s.intent = ${input.intent}::offer_intent`];
  parts.push(chosenType(input.type, sql`s.type`));
  if (input.locality?.length) {
    parts.push(
      input.around
        ? sql`s.places && array(${chosenPlaces(input.locality, input.around)})`
        : sql`s.places && ${input.locality}::uuid[]`,
    );
  }
  if (input.minArea !== undefined) parts.push(sql`s.area_sqft >= ${input.minArea}`);
  if (input.maxArea !== undefined) parts.push(sql`s.area_sqft <= ${input.maxArea}`);
  if (input.bedrooms !== undefined) parts.push(sql`s.bedrooms >= ${input.bedrooms}`);
  parts.push(...Object.values(facetConditions(input, FACTS)));
  parts.push(...wordConditions(input.words ?? "", sql`s.words`, input.lacking));
  const at = position();
  const area: RawBuilder<unknown>[] = [];
  if (input.box) {
    const [west, south, east, north] = input.box;
    if (inSquares) {
      area.push(sql`s.longitude between ${west} and ${east}`, sql`s.latitude between ${south} and ${north}`);
    } else area.push(sql`${at.spot} <@ box(point(${west}, ${south}), point(${east}, ${north}))`);
  }
  if (input.shape) {
    const corners = input.shape.map(([lng, lat]) => `(${lng},${lat})`).join(",");
    area.push(sql`${at.spot} <@ ${`(${corners})`}::polygon`);
  }
  if (input.near) {
    const { lng, lat, reachLng, reachLat } = reach(input.near, input.within ?? 5);
    area.push(
      sql`${at.spot} <@ box(point(${lng - reachLng}, ${lat - reachLat}), point(${lng + reachLng}, ${lat + reachLat}))`,
      sql`((${at.longitude} - ${lng}) / ${reachLng}) ^ 2 + ((${at.latitude} - ${lat}) / ${reachLat}) ^ 2 <= 1`,
    );
  }
  if (switches.exactPin) parts.push(...area);
  // Without exact pins the localities inside the area are asked for.
  else if (area.length) parts.push(sql`s.places[1] in (select c.id from locality c where ${and(area)})`);
  const offer = offerFilter(input);
  if (offer) parts.push(offer.some);
  return parts;
}

/**
 * What a row `s` must also meet to be news of a time. With a price, seller or brokerage asked for, the new offer
 * itself has to meet them: a dearer one beside an old match is no news.
 */
export function newIn(input: Wanted, since: Date, until: Date): RawBuilder<unknown>[] {
  const offer = offerFilter(input);
  if (!offer) return [sql`s.latest > ${since}`, sql`s.latest <= ${until}`];
  const published = sql`(e ->> 'published')::timestamptz`;
  return [
    sql`s.latest > ${since}`,
    sql`exists (select 1 ${offer.offers} and ${published} > ${since} and ${published} <= ${until})`,
  ];
}

const weight = (name: (typeof FACTORS)[number]["name"]) =>
  sql`${FACTORS.find((factor) => factor.name === name)!.weight}::float8`;

/** As in `order.ts`, but counted on the day the row was built, which is the day of its order value. */
const recent = (column: string, days: number) =>
  sql`greatest(0, 1 - (s.built_at::date - ${sql.ref(column)}::date) / ${days}::float8)`;

const DIRECTION = {
  best: "desc",
  newest: "desc",
  price_low: "asc",
  price_high: "desc",
  area_low: "asc",
  area_high: "desc",
  views: "desc",
} as const;

/**
 * A partly matching row can beat the last of `take` wholly matching ones only if its column of all offers reaches
 * that far. The offers that match are never cheaper, dearer, confirmed later or newer than all offers together.
 * Each has two ends, because the database expects a third of all rows from one unknown end and then reads another index.
 */
function reachable(input: Filters, take: number): RawBuilder<unknown> | null {
  const last = (value: RawBuilder<unknown>) => sql`(select ${value} from whole having count(*) = ${take})`;
  const most = Number.MAX_SAFE_INTEGER;
  if (input.sort === "price_low") return sql`s.low between 0 and coalesce(${last(sql`max(key)`)}, ${most})`;
  if (input.sort === "price_high") return sql`s.high between coalesce(${last(sql`min(key)`)}, 0) and ${most}`;
  if (input.sort === "area_low") return sql`s.area_sqft <= coalesce(${last(sql`max(key)`)}, ${most})`;
  if (input.sort === "area_high") return sql`s.area_sqft >= coalesce(${last(sql`min(key)`)}, 0)`;
  if (input.sort === "views") return sql`s.views >= coalesce(${last(sql`min(key)`)}, 0)`;
  if (input.sort === "newest")
    return sql`s.latest between coalesce(${last(sql`min(key)`)}, '-infinity') and 'infinity'`;
  if (input.near) return null;
  return sql`s.order_most between coalesce(${last(sql`min(key) - 0.001`)}, '-infinity') and 'infinity'`;
}

/** What a row is sorted by. `m` holds the values of the offers that match, `s` of all offers. */
function sortKey(input: Filters, m: string, few: boolean): RawBuilder<unknown> {
  // Few rows match. Adding nothing keeps the database from walking the index of the order to find them.
  const column = (name: string, nothing = sql`0`) =>
    few ? sql`(${sql.ref(name)} + ${nothing})` : sql`${sql.ref(name)}`;
  if (input.sort === "newest") return column(`${m}.published`, sql`interval '0'`);
  if (input.sort === "price_low") return column(`${m}.low`);
  if (input.sort === "price_high") return column(`${m}.high`);
  if (input.sort === "views") return column("s.views");
  if (input.sort !== "best") return column("s.area_sqft");
  const changes: RawBuilder<unknown>[] = [];
  if (m === "m") {
    changes.push(
      sql`${weight("freshness")} * (${recent("m.confirmed", FULL.freshDays)} - ${recent("s.confirmed", FULL.freshDays)})`,
      sql`${weight("newness")} * (${recent("m.published", FULL.newDays)} - ${recent("s.published", FULL.newDays)})`,
    );
  }
  if (input.near) {
    const { lng, lat, reachLng, reachLat } = reach(input.near, input.within);
    const at = position();
    changes.push(sql`${weight("closeness")} * (greatest(0, 1 - sqrt(((${at.longitude} - ${lng}) / ${reachLng}) ^ 2
      + ((${at.latitude} - ${lat}) / ${reachLat}) ^ 2)) - 1)`);
  }
  // A plain column can be read in order from its index.
  if (!changes.length) return column("s.order_value");
  const sum = sql`s.order_value + ${sql.join(changes, sql` + `)}`;
  return input.near ? sum : settled(sum);
}

/** The rows of one page, in order. */
export function rowPage(input: Filters, take: number, skip: number, extra: RawBuilder<unknown>[], few = false) {
  const offer = offerFilter(input);
  const at = position();
  const rows = sql`search_row s${at.join}`;
  const where = [...rowConditions(input), ...extra];
  const direction = sql.raw(DIRECTION[input.sort]);
  const matching = ({ offers }: NonNullable<typeof offer>) => sql`
    select min((e ->> 'price')::bigint) as low, max((e ->> 'price')::bigint) as high,
      count(distinct e ->> 'seller')::int as sellers, max((e ->> 'confirmed')::timestamptz) as confirmed,
      min((e ->> 'published')::timestamptz) as published ${offers}`;
  const columns = (
    m: string,
    key = sortKey(input, m, few),
  ) => sql`s.property_id as id, s.type, ${sql.ref(m)}.low, ${sql.ref(m)}.high,
    ${sql.ref(m)}.sellers, s.low as all_low, s.high as all_high, s.sellers as all_sellers, ${sql.ref(m)}.confirmed,
    ${sql.ref(m)}.published, ${at.latitude} as latitude, ${at.longitude} as longitude, ${at.exact} as exact_place,
    s.area_sqft, s.bedrooms, s.frozen, s.views,
    s.places[1] as place, ${key} as key`;
  const first = sql`order by key ${direction}, id desc limit ${take + skip}`;
  const whole = sql`select ${columns("s")} from ${rows}
    where ${and(offer ? [...where, offer.every] : where)} ${first}`;
  // Where only some offers match, which needs two or more sellers.
  let found = whole;
  const ownOrder = orderOf(input);
  if (offer && ownOrder) {
    // As in `sortKey`.
    const one = few ? sql`(${sql.ref(ownOrder)} + 0)` : sql.ref(ownOrder);
    found = sql`select ${columns("m", one)} from ${rows} cross join lateral (${matching(offer)}) m
      where ${and([...where, sql`${one} is not null`])} order by ${one} desc, s.property_id desc limit ${take + skip}`;
  } else if (offer) {
    const bound = reachable(input, take + skip);
    const partly = [...where, sql`s.sellers > 1`, offer.notEvery, ...(bound ? [bound] : [])];
    found = sql`with whole as materialized (${whole})
      select * from whole union all (select ${columns("m")} from ${rows} cross join lateral (${matching(offer)}) m where ${and(partly)} ${first})`;
  }
  const order = sql`order by key ${direction}, id desc`;
  return sql`
    with found as (${found}), page as (select * from found ${order} limit ${take} offset ${skip})
    select r.id, r.type, p.typed_address, r.latitude, r.longitude, r.exact_place, r.area_sqft, r.bedrooms,
      r.low, r.high, r.sellers, r.all_low, r.all_high, r.all_sellers, r.confirmed, r.published, r.frozen, r.views,
      l.name_en, l.name_hi, l.district,
      (select m.variants from media m join offer o on o.id = m.offer_id
        where o.property_id = r.id and o.status = 'live' and m.kind = 'photo' and m.state = 'ready'
        order by m.position, m.id limit 1) as photo
    from page r join property p on p.id = r.id join locality l on l.id = r.place
    ${order}`;
}

/** Counts to one more than can be listed. */
export function rowCount(input: Wanted) {
  const { minPrice, maxPrice, seller, noBrokerage } = input;
  const rows = (parts: RawBuilder<unknown>[]) => sql`select 1 from search_row s where ${and(parts)}`;
  let found = rows(rowConditions(input));
  // Between two prices most rows match by their lowest price, which one index holds. The rest have a cheaper offer too.
  if (minPrice !== undefined && maxPrice !== undefined && !seller && !noBrokerage) {
    const lowest = rowConditions({ ...input, minPrice: undefined, maxPrice: undefined });
    found = sql`(${rows([...lowest, sql`s.low between ${minPrice} and ${maxPrice}`])})
      union all (${rows([...rowConditions(input), sql`s.low < ${minPrice}`, sql`s.sellers > 1`])})`;
  }
  return sql<{ total: number }>`select count(*)::int as total from (${found} limit ${settings.searchMost + 1}) t`;
}
/** The number of a square as `map_square` in the database makes it: the bits of both numbers in turn. */
function squareAt(x: number, y: number, level: number): bigint {
  let square = 0n;
  for (let bit = level - 1; bit >= 0; bit--) {
    square = (square << 2n) | BigInt((x >> bit) & 1) | (BigInt((y >> bit) & 1) << 1n);
  }
  return square;
}

/** The runs of deepest squares that cover an area, from the finest zoom that needs at most `MOST_SQUARES`. */
export function squaresOf([west, south, east, north]: NonNullable<Filters["box"]>) {
  const at = (degrees: number, level: number) => Math.floor(((degrees + 180) / 360) * 2 ** level);
  let level = DEEPEST;
  const sides = () => [at(west, level), at(east, level), at(south, level), at(north, level)] as const;
  for (; ; level--) {
    const [x0, x1, y0, y1] = sides();
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= MOST_SQUARES) break;
  }
  const [x0, x1, y0, y1] = sides();
  const found: bigint[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) found.push(squareAt(x, y, level));
  found.sort((a, b) => (a < b ? -1 : 1));
  const deeper = BigInt(2 * (DEEPEST - level));
  const runs: { first: bigint; last: bigint }[] = [];
  for (const square of found) {
    const first = square << deeper;
    const last = ((square + 1n) << deeper) - 1n;
    const before = runs.at(-1);
    if (before && before.last + 1n === first) before.last = last;
    else runs.push({ first, last });
  }
  return runs;
}

/** Points of the map, grouped in squares of `360 / 2 ** level` degrees. */
export function rowMap(input: Filters, level: number) {
  const offer = offerFilter(input);
  // A place, words or a drawn shape leave few rows, which their own indexes find. Without them the index by
  // square holds all that is needed, and the rows themselves are not read.
  const exact = switches.exactPin && input.box && !input.locality && !input.words && !input.shape && !input.near;
  const squares = exact ? squaresOf(input.box!) : null;
  const at = position();
  const from = squares
    ? sql`unnest(${squares.map((run) => String(run.first))}::bigint[], ${squares.map((run) => String(run.last))}::bigint[])
        as run (first, last) join search_row s on s.square between run.first and run.last`
    : sql`search_row s${at.join}`;
  const low =
    offer && !offer.cheapest
      ? sql`case when s.sellers = 1 then s.low else (select min((e ->> 'price')::bigint) ${offer.offers}) end`
      : sql`s.low`;
  return sql`
    select avg(latitude) as latitude, avg(longitude) as longitude, count(*)::int as count, min(low) as low,
      case when count(*) = 1 then any_value(id) end as id, bool_and(exact) as exact,
      min(longitude) as west, min(latitude) as south, max(longitude) as east, max(latitude) as north
    from (
      select s.property_id as id, ${at.latitude} as latitude, ${at.longitude} as longitude, ${at.exact} as exact,
        ${at.square} as square, ${low} as low
      from ${from} where ${and(rowConditions(input, !!squares))}
    ) found
    group by square >> ${2 * (24 - level)}::int`;
}
