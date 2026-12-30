import { type Db, slowly, sql, type Trx } from "../db.ts";
import { metresBetween, type Point } from "../geo.ts";
import { forgetNames } from "../modules/search.ts";
import { soundsOf } from "../names.ts";
import { searchKeys } from "../place-file.ts";
import { settings } from "../settings.ts";

interface Listed {
  id: string;
  name: string;
  areaId: string | null;
  at: Point;
  sellers: string[];
}

interface Area {
  id: string;
  learned: boolean;
  sounds: Set<string>;
  at: Point | null;
  radiusKm: number;
}

const km = (a: Point, b: Point) => metresBetween(a, b) / 1000;

const middle = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
};
/** The middle value of each side, which one wrong pin does not move. */
const centreOf = (pins: Point[]): Point => [middle(pins.map(([lng]) => lng)), middle(pins.map(([, lat]) => lat))];

/** Large enough for nine of ten pins. */
function sizeOf(centre: Point, pins: Point[]): number {
  const far = pins.map((pin) => km(centre, pin)).sort((a, b) => a - b);
  const most = far[Math.min(far.length - 1, Math.floor(far.length * 0.9))]!;
  return Math.round(Math.min(settings.areas.mostKm, Math.max(settings.areas.leastKm, most)) * 100) / 100;
}

/** Names that sound alike and lie together, the largest group first. */
export function groupsOf(listed: Listed[]): Listed[][] {
  const bySound = Map.groupBy(listed, ({ name }) => soundsOf(name).at(-1) ?? "");
  const groups: Listed[][] = [];
  for (const [sound, all] of bySound) {
    let left = sound ? all : [];
    while (left.length) {
      const near = (centre: Point) => left.filter(({ at }) => km(centre, at) <= settings.areas.joinKm);
      const first = left.map(({ at }) => near(at)).reduce((a, b) => (b.length > a.length ? b : a));
      const group = near(centreOf(first.map(({ at }) => at)));
      const found = group.length ? group : first;
      groups.push(found);
      left = left.filter((one) => !found.includes(one));
    }
  }
  return groups.sort((a, b) => b.length - a.length);
}

const HINDI = /\p{Script=Devanagari}/u;
/** The spelling used most often, and of two the one with the most words: "Shankar Nagar", not "Shankarnagar". */
function usual(names: string[]): string | null {
  const counted = new Map<string, number>();
  for (const name of names) counted.set(name, (counted.get(name) ?? 0) + 1);
  const words = (name: string) => name.split(" ").length;
  return [...counted].sort((a, b) => b[1] - a[1] || words(b[0]) - words(a[0]))[0]?.[0] ?? null;
}
const titled = (name: string) => name.replace(/(?<![\p{L}\p{M}])\p{Ll}/gu, (letter) => letter.toUpperCase());

function namesOf(group: Listed[]) {
  const names = group.map(({ name }) => titled(name.replace(/\s+/g, " ").trim()));
  const english = usual(names.filter((name) => !HINDI.test(name)));
  const hindi = usual(names.filter((name) => HINDI.test(name)));
  const nameEn = english ?? hindi!;
  const aliases = [...new Set(names)].filter((name) => name !== nameEn && name !== hindi).slice(0, 10);
  return { nameEn, nameHi: hindi, aliases, searchKeys: searchKeys([nameEn, hindi, ...aliases]) };
}

async function learnCity(trx: Trx, cityId: string): Promise<boolean> {
  const { rows: listed } = await sql<Listed>`
    select p.id, p.area_name as name, p.area_id, array[p.longitude, p.latitude] as at,
      array(select distinct o.seller_id::text from offer o where o.property_id = p.id and o.status = 'live') as sellers
    from property p join locality l on l.id = p.locality_id
    where p.area_name is not null and p.status <> 'merged' and coalesce(l.parent_id, l.id) = ${cityId}
      or p.area_name is not null and p.status <> 'merged' and l.id = ${cityId}`.execute(trx);
  const { rows: known } = await sql<Omit<Area, "sounds"> & { names: string[]; notNames: string[] }>`
    select id, learned, array_remove(array[name_en, name_hi], null) || aliases as names, not_names,
      case when longitude is not null then array[longitude, latitude] end as at, radius_km::float8 as radius_km
    from locality where parent_id = ${cityId} and kind = 'locality' and merged_into is null`.execute(trx);
  const areas: Area[] = known.map(({ names, notNames, ...area }) => ({
    ...area,
    sounds: new Set(names.flatMap(soundsOf).filter((sound) => !notNames.includes(sound))),
  }));

  const wanted = new Map<string, string | null>();
  const left: Listed[] = [];
  const far: { one: Listed; away: number }[] = [];
  for (const one of listed) {
    const sounds = soundsOf(one.name);
    const named = areas
      .filter((area) => area.at && sounds.some((sound) => area.sounds.has(sound)))
      .map((area) => ({ area, away: Math.max(0, km(area.at!, one.at) - area.radiusKm) }))
      .sort((a, b) => a.away - b.away)[0];
    if (named && named.away <= settings.areas.joinKm) wanted.set(one.id, named.area.id);
    else {
      left.push(one);
      if (named && named.away > settings.areas.farKm) far.push({ one, away: named.away });
    }
  }

  let changed = false;
  for (const group of groupsOf(left)) {
    const live = group.filter(({ sellers }) => sellers.length);
    if (new Set(live.flatMap(({ sellers }) => sellers)).size < settings.areas.sellers) continue;
    const pins = live.map(({ at }) => at);
    const [longitude, latitude] = centreOf(pins);
    const { rows } = await sql<{ id: string }>`
      insert into locality (official_code, kind, state_code, district, tehsil, parent_id, learned, name_en, name_hi, aliases,
        search_keys, longitude, latitude, radius_km)
      select 'area-' || uuidv7(), 'locality', state_code, district, tehsil, id, true, n.name_en, n.name_hi, n.aliases,
        n.search_keys, ${longitude}, ${latitude}, ${sizeOf([longitude, latitude], pins)}
      from locality, jsonb_to_record(${JSON.stringify(namesOf(live))}::jsonb)
        as x("nameEn" text, "nameHi" text, aliases text[], "searchKeys" text),
        lateral (select x."nameEn" as name_en, x."nameHi" as name_hi, x.aliases, x."searchKeys" as search_keys) n
      where id = ${cityId} returning id`.execute(trx);
    for (const { id } of group) wanted.set(id, rows[0]!.id);
    changed = true;
  }

  const moved = listed.filter(({ id, areaId }) => (wanted.get(id) ?? null) !== areaId);
  if (moved.length) {
    await sql`update property p set area_id = m.area_id
      from jsonb_to_recordset(${JSON.stringify(moved.map(({ id }) => ({ id, area_id: wanted.get(id) ?? null })))}::jsonb)
        as m(id uuid, area_id uuid) where p.id = m.id`.execute(trx);
  }
  // Only areas that were learned follow their pins. An official place stays where it is.
  for (const { id, learned, at, radiusKm } of areas) {
    const pins = learned ? listed.filter((one) => one.sellers.length && wanted.get(one.id) === id) : [];
    if (pins.length < settings.areas.sellers) continue;
    const centre = centreOf(pins.map((one) => one.at));
    const size = sizeOf(
      centre,
      pins.map((one) => one.at),
    );
    if (at && km(at, centre) < 0.1 && Math.abs(size - radiusKm) < 0.1) continue;
    await trx
      .updateTable("locality")
      .set({ longitude: centre[0], latitude: centre[1], radiusKm: size })
      .where("id", "=", id)
      .execute();
  }

  // Nobody borrows the name of a better area. Three sellers of one name together have made it an area of its own above.
  for (const { one, away } of far) {
    if (wanted.has(one.id)) continue;
    await sql`insert into fraud_signal (kind, account_id, offer_id, details, fingerprint)
      select 'far_area', seller_id, id, jsonb_build_object('area', ${one.name}::text, 'km', ${Math.round(away)}::int),
        'far_area|' || id || '|' || md5(lower(${one.name}))
      from offer where property_id = ${one.id} and status = 'live'
      on conflict (fingerprint) do nothing`.execute(trx);
  }
  return changed;
}

/** Builds the areas of each city in which a listing with a typed name changed since the last run. */
export async function learnAreas(db: Db): Promise<void> {
  const { rows } = await sql<{ id: string }>`
    select distinct coalesce(case when l.kind = 'locality' and up.kind = 'city' then up.id end, l.id) as id
    from property p join locality l on l.id = p.locality_id left join locality up on up.id = l.parent_id
    where p.area_name is not null and (p.area_id is null
      or p.updated_at > coalesce((select ran_at from system_run where name = 'areas'), '-infinity') - interval '10 minutes')`.execute(
    db,
  );
  let changed = false;
  for (const { id } of rows) changed = (await slowly(db, (trx) => learnCity(trx, id), 120)) || changed;
  if (changed) forgetNames();
}
