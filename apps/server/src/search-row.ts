import { sql, type Trx } from "./db.ts";
import type { OfferIntent } from "./db-types.ts";
import {
  and,
  conditions,
  newer,
  published,
  seenByStaff,
  settled,
  source,
  splitWords,
  withTimes,
} from "./modules/search.ts";
import { soundsOf } from "./names.ts";
import { rowsChanged } from "./public-change.ts";

const INTENTS = ["sale", "rent"] as const;
const ROLES = ["owner", "representative", "broker", "builder"] as const;

/** Each word as it is written, and after "~" its sound, so that both spellings of a name meet. */
export function wordsOf(...texts: (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    const words = splitWords(text);
    for (const word of words) found.add(word);
    // The whole name too, because people write "Shankarnagar" for "Shankar Nagar".
    for (const word of [...words, words.join("")]) {
      for (const sound of soundsOf(word)) if (sound.length > 1) found.add(`~${sound}`);
    }
  }
  return [...found];
}

interface Facts {
  propertyId: string;
  placeNames: string[];
  builders: string[] | null;
  typedAddress: string;
  projectName: string | null;
  areaName: string | null;
  [column: string]: unknown;
}

/** The order value for a search that asks for one kind of seller, as `rows.ts` would work it out. */
const orderOf = (role: (typeof ROLES)[number]) => sql`(
  select ${withTimes(sql`r.score`, "m.confirmed", "m.published")} from (
    select max(o.availability_confirmed_at) as confirmed, min(o.published_at) as published from offer o
    where o.property_id = r.id and o.status = 'live' and o.intent = ${sql.ref("wanted.intent")} and o.seller_role = ${role}::seller_role
    having count(*) > 0
  ) m) as ${sql.ref(`order_${role}`)}`;

/** What the rows of these properties say now, read from the offers themselves. */
async function factsOf(trx: Trx, ids: string[], intent: OfferIntent) {
  const input = { intent, sort: "best", within: 5 } as const;
  const { rows } = await sql<Facts>`
    with found as (
      select o.property_id as id, min(o.price_paise) as low, max(o.price_paise) as high,
        count(distinct o.seller_id)::int as sellers, max(o.availability_confirmed_at) as confirmed,
        min(o.published_at) as published, max(o.published_at) as latest, min(p.area_sqft) as area,
        min(seen.latitude) as latitude, min(seen.longitude) as longitude, bool_and(seen.exact) as exact_place,
        jsonb_agg(jsonb_build_object('price', o.price_paise, 'role', o.seller_role, 'seller', o.seller_id,
          'confirmed', o.availability_confirmed_at, 'published', o.published_at,
          'free', coalesce(o.brokerage_paise = 0, false)) order by o.price_paise, o.id)::text as offers,
        array_remove(array[case when bool_or(o.brokerage_paise = 0) then 'free' end,
          case when bool_and(coalesce(o.brokerage_paise = 0, false)) then 'all_free' end], null) as free
      from ${source()}
      where ${and(conditions(input, true))} and o.property_id = any(${ids}::uuid[])
      group by o.property_id
    ), ${published(input)}
    select r.id as property_id, p.type, above.places, above.names as place_names, r.latitude, r.longitude, r.exact_place,
      p.area_sqft, p.bedrooms, r.low, r.high, r.sellers, r.offers, r.confirmed, r.published, r.latest, p.status = 'frozen' as frozen,
      ${settled(sql`r.score`)} as order_value,
      r.score + ${newer("r.latest", "r.published")} as order_most, p.typed_address, p.project_name, p.area_name, views_of(r.id) as views,
      property_marks(p.bedrooms, p.details) || room_marks(p.id) || r.free || case when ${seenByStaff("p.id")} then '{seen}'::text[] else '{}' end as marks,
      (p.details ->> 'builtYear')::int as built_year, (p.details ->> 'readyBy')::date::text as ready_by,
      ${sql.join(ROLES.map(orderOf))},
      (select array_agg(distinct a.display_name) from offer o join account a on a.id = o.seller_id
        where o.property_id = r.id and o.status = 'live' and o.seller_role = 'builder') as builders
    from ranked r join property p on p.id = r.id cross join (select ${intent}::offer_intent as intent) wanted
    cross join lateral (
      with recursive up as (
        select l.id, l.parent_id, l.name_en, l.name_hi, l.aliases, case when l.id = p.area_id then 0 else 1 end as step
        from locality l where l.id in (p.area_id, p.locality_id)
        union
        select l.id, l.parent_id, l.name_en, l.name_hi, l.aliases, up.step + 1 from locality l join up on l.id = up.parent_id
      )
      -- Places that were joined to these come last, so that an old link or saved search still finds the property.
      select (select array_agg(id order by step) from (select id, min(step) as step from up group by id) one)
          || array(select l.id from locality l join up on l.merged_into = up.id) as places,
        (select array_agg(distinct name) from up, unnest(array[name_en, name_hi] || aliases) as name where name is not null) as names
    ) above`.execute(trx);
  return rows;
}

/** One build of a property at a time: of two at once the one that read first could save last. All take them in one order. */
export const lockRows = (trx: Trx, ids: string[]) =>
  sql`select pg_advisory_xact_lock(hashtextextended('search_row|' || id, 0))
    from unnest(${[...ids].sort()}::text[]) as id`.execute(trx);

/** Which of these properties the lists show now. A frozen one is not featured. */
async function listed(trx: Trx, ids: string[]): Promise<Set<string>> {
  const { rows } = await sql<{ mark: string }>`
    select concat_ws('|', property_id, intent, frozen) as mark from search_row
    where property_id = any(${ids}::uuid[])`.execute(trx);
  return new Set(rows.map((row) => row.mark));
}

/** Builds the rows of these properties again, and removes those that are no longer public. */
export async function buildSearchRows(trx: Trx, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await lockRows(trx, ids);
  for (const intent of INTENTS) {
    const rows = await factsOf(trx, ids, intent);
    const ready = rows.map(({ placeNames, builders, typedAddress, projectName, areaName, ...row }) => ({
      ...row,
      intent,
      words: wordsOf(typedAddress, projectName, areaName, ...placeNames, ...(builders ?? [])),
      builtAt: sql<Date>`now()`,
    }));
    await sql`
      delete from search_row where intent = ${intent}::offer_intent and property_id = any(${ids}::uuid[])
        and property_id <> all(${rows.map((row) => row.propertyId)}::uuid[])`.execute(trx);
    if (!ready.length) continue;
    await trx
      .insertInto("searchRow")
      // biome-ignore lint/suspicious/noExplicitAny: the columns come from the query above
      .values(ready as any)
      .onConflict((conflict) =>
        conflict.columns(["propertyId", "intent"]).doUpdateSet((eb) => ({
          type: eb.ref("excluded.type"),
          places: eb.ref("excluded.places"),
          latitude: eb.ref("excluded.latitude"),
          longitude: eb.ref("excluded.longitude"),
          exactPlace: eb.ref("excluded.exactPlace"),
          areaSqft: eb.ref("excluded.areaSqft"),
          bedrooms: eb.ref("excluded.bedrooms"),
          low: eb.ref("excluded.low"),
          high: eb.ref("excluded.high"),
          sellers: eb.ref("excluded.sellers"),
          offers: eb.ref("excluded.offers"),
          confirmed: eb.ref("excluded.confirmed"),
          published: eb.ref("excluded.published"),
          latest: eb.ref("excluded.latest"),
          frozen: eb.ref("excluded.frozen"),
          orderValue: eb.ref("excluded.orderValue"),
          orderMost: eb.ref("excluded.orderMost"),
          words: eb.ref("excluded.words"),
          marks: eb.ref("excluded.marks"),
          builtYear: eb.ref("excluded.builtYear"),
          readyBy: eb.ref("excluded.readyBy"),
          orderOwner: eb.ref("excluded.orderOwner"),
          orderRepresentative: eb.ref("excluded.orderRepresentative"),
          orderBroker: eb.ref("excluded.orderBroker"),
          orderBuilder: eb.ref("excluded.orderBuilder"),
          views: eb.ref("excluded.views"),
          builtAt: eb.ref("excluded.builtAt"),
        })),
      )
      .execute();
  }
}

/** Takes the oldest changes from the list and builds their rows. Returns how many changes it took. */
export async function buildChanged(trx: Trx, most: number): Promise<number> {
  const { rows } = await sql<{ propertyId: string; gone: boolean }>`
    delete from search_change where id in (
      select id from search_change order by id limit ${most} for update skip locked
    ) returning property_id, gone`.execute(trx);
  const ids = [...new Set(rows.map((row) => row.propertyId))];
  await lockRows(trx, ids);
  const before = await listed(trx, ids);
  await buildSearchRows(trx, ids);
  const after = await listed(trx, ids);
  const moved = before.size !== after.size || [...after].some((mark) => !before.has(mark));
  // Home and place pages read the rows, so they are refreshed once the rows are new.
  await rowsChanged(trx, ids, moved || rows.some((row) => row.gone));
  return rows.length;
}
