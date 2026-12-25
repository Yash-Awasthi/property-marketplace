/**
 * The published order of results. The factors, their weights and their sentences are here only:
 * the ranking policy repeats them, and a test compares the two. Payment is not a factor.
 */
import { type RawBuilder, sql } from "../../db.ts";
import { speaksFor } from "../../office.ts";
import { settings } from "../../settings.ts";
import { type Filters, reach } from "./filters.ts";

/** In order of weight. */
export const FACTORS = [
  { name: "closeness", weight: 35, policy: "How closely the property matches the search" },
  { name: "checks", weight: 30, policy: "Which checks have passed" },
  { name: "freshness", weight: 20, policy: "How recently availability was confirmed" },
  { name: "completeness", weight: 10, policy: "How complete the information is" },
  { name: "newness", weight: 5, policy: "How new the listing is" },
] as const;

/** Where each factor is full. */
export const FULL = { checks: 4, facts: 6, photos: 5, freshDays: settings.reconfirmDays, newDays: 30 };

/** The sorts a person can choose instead, and how the policy names them. */
export const OTHER_SORTS = {
  policy: "You can also sort by price, area or date.",
  sorts: ["price_low", "price_high", "area_low", "area_high", "newest"],
} as const;

/** The order of the sellers of one property, as `sellersOf` gives it. */
export const SELLER_ORDER = {
  keys: ["checks_passed", "availability_confirmed"],
  policy: "First by checks passed, then by the latest update.",
} as const;

/** Columns of the table `found`, one row for each property. Every order ends in the id, so pages do not overlap. */
export const SORTS: Record<Exclude<Filters["sort"], "best">, RawBuilder<unknown>> = {
  newest: sql`published desc, id desc`,
  price_low: sql`low asc, id desc`,
  price_high: sql`high desc, id desc`,
  area_low: sql`area asc, id desc`,
  area_high: sql`area desc, id desc`,
};

const weight = (name: (typeof FACTORS)[number]["name"]) =>
  sql`${FACTORS.find((factor) => factor.name === name)!.weight}::float8`;

/**
 * Without a distance every score is a whole number of these parts. Brought to it, equal scores are equal in every
 * digit, however they were added up, and the id decides between them.
 */
export const settled = (score: RawBuilder<unknown>) => {
  const parts = sql.raw(`${30 * FULL.freshDays}::float8`);
  return sql`round((${score}) * ${parts}) / ${parts}`;
};

/** Every match meets every filter, so only the distance from a chosen place can tell two apart. */
function closeness(input: Filters) {
  if (!input.near) return sql`1`;
  const { lng, lat, reachLng, reachLat } = reach(input.near, input.within);
  return sql`greatest(0, 1 - sqrt(((f.longitude - ${lng}) / ${reachLng}) ^ 2 + ((f.latitude - ${lat}) / ${reachLat}) ^ 2))`;
}

/** 1 today, 0 after this many days. Whole days, so that the order holds while someone pages through it. */
const recent = (column: string, days: number) =>
  sql`greatest(0, 1 - (current_date - ${sql.ref(column)}::date) / ${days}::float8)`;

/** How much newness would add if a listing were as new as `newest`. */
export const newer = (newest: string, published: string) =>
  sql`${weight("newness")} * (${recent(newest, FULL.newDays)} - ${recent(published, FULL.newDays)})`;

/** What the score is if only offers with these two times count. `f` has the times of all offers. */
export const withTimes = (score: RawBuilder<unknown>, confirmed: string, published: string) =>
  settled(sql`${settled(score)} + ${weight("freshness")} * (${recent(confirmed, FULL.freshDays)} - ${recent("r.confirmed", FULL.freshDays)})
    + ${weight("newness")} * (${recent(published, FULL.newDays)} - ${recent("r.published", FULL.newDays)})`);

/** The table `ranked`: every row of `found` with its place in the published order. */
export function published(input: Filters): RawBuilder<unknown> {
  // A kind of check counts once, however many sellers have it.
  return sql`proof as (
      select f.id, v.kind from found f
      join offer o on o.property_id = f.id and o.status = 'live'
      join verification v on ${speaksFor}
      where v.result = 'passed' and v.revoked_at is null and (v.expires_at is null or v.expires_at > now())
        and (v.kind = 'identity' or (o.seller_role = 'broker' and v.kind = 'rera_agent')
          or (o.seller_role = 'builder' and v.kind in ('business', 'rera_project')))
      union
      select f.id, 'authority' from found f
      join offer o on o.property_id = f.id and o.status = 'live'
      join authority a on a.offer_id = o.id
      where a.result = 'passed' and a.revoked_at is null
      union
      select f.id, 'live_video' from found f
      join offer o on o.property_id = f.id and o.status = 'live'
      join live_video_check c on c.offer_id = o.id
      where c.result = 'passed' and (c.expires_at is null or c.expires_at > now())
      union
      select f.id, 'site_visit' from found f
      join offer o on o.property_id = f.id and o.status = 'live'
      join site_visit s on s.offer_id = o.id
      where s.result = 'passed' and (s.expires_at is null or s.expires_at > now())
      union
      select f.id, 'site_visit' from found f join property p on p.id = f.id where p.location_from = 'site_visit'
    ), checked as (
      select id, count(*) as checks from proof group by id
    ), pictured as (
      select f.id, count(distinct coalesce(encode(m.sha256, 'hex'), m.id::text)) as photos from found f
      join offer o on o.property_id = f.id and o.status = 'live'
      join media m on m.offer_id = o.id
      where m.kind = 'photo' and m.state = 'ready'
      group by f.id
    ), scored as (
      select f.*,
        ${weight("closeness")} * ${closeness(input)}
        + ${weight("checks")} * least(coalesce(c.checks, 0), ${FULL.checks}) / ${FULL.checks}::float8
        + ${weight("freshness")} * ${recent("f.confirmed", FULL.freshDays)}
        + ${weight("completeness")} * (
            least((select count(*) from jsonb_object_keys(p.details - 'addedBy' - 'identity')), ${FULL.facts}) / ${FULL.facts}::float8
            + least(coalesce(i.photos, 0), ${FULL.photos}) / ${FULL.photos}::float8
          ) / 2
        + ${weight("newness")} * ${recent("f.published", FULL.newDays)} as score
      from found f join property p on p.id = f.id
      left join checked c on c.id = f.id
      left join pictured i on i.id = f.id
    ), ranked as (
      select *, row_number() over (order by ${input.near ? sql`score` : settled(sql`score`)} desc, id desc) as rank from scored
    )`;
}

/** Kept for one release behind the switch `publishedOrder`: only the latest confirmed are ranked. */
export const before: RawBuilder<unknown> = sql`latest as (
      select f.*,
        (p.location_from = 'site_visit')::int + (select count(distinct v.kind) from offer o join verification v on ${speaksFor}
          where o.property_id = f.id and o.status = 'live' and v.result = 'passed' and (v.expires_at is null or v.expires_at > now()))::int as checks,
        (select count(*) from jsonb_object_keys(p.details)) as facts
      from found f join property p on p.id = f.id
      order by f.confirmed desc limit ${settings.searchMost}
    ), ranked as (
      select *, row_number() over (order by checks desc, confirmed desc, facts desc, id desc) as rank from latest
    )`;
