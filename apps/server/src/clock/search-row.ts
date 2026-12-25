import { type Db, lock, sql, type Trx } from "../db.ts";
import { buildChanged, buildSearchRows } from "../search-row.ts";
import { settings } from "../settings.ts";

/** Builds the rows of everything that changed, until the list is empty or the time is up. */
export async function buildSearch(db: Db, forMs = 8_000): Promise<void> {
  const until = Date.now() + forMs;
  let taken = 1;
  while (taken && Date.now() < until) {
    taken = await db.transaction().execute((trx) => buildChanged(trx, settings.searchRows.group));
  }
}

/** Where the build of all rows stands, and what it has found. */
interface Report {
  day: string;
  after: string;
  done: boolean;
  /** True from the end of the first build on. Only then is a difference a mistake. */
  complete?: true;
  checked: number;
  different: number;
  removed: number;
  /** The first hundred that were different. */
  ids: string[];
}

const NAME = "search-compare";
const MOST_IDS = 100;

/** What a row says, without the order value, which is another one every day. */
async function marks(trx: Trx, ids: string[]) {
  const { rows } = await sql<{ propertyId: string; mark: string }>`
    select property_id, md5(string_agg(row(intent, type, places, latitude, longitude, exact_place, area_sqft, bedrooms,
      low, high, sellers, offers, confirmed, published, frozen, array(select unnest(words) order by 1),
      array(select unnest(marks) order by 1), built_year, ready_by)::text,
      '' order by intent)) as mark
    from search_row where property_id = any(${ids}::uuid[]) group by property_id`.execute(trx);
  return new Map(rows.map((row) => [row.propertyId, row.mark]));
}

/** The next properties that are public or still have a row. */
async function group(trx: Trx, report: Report, size: number) {
  await lock(trx, "search_rows");
  const { rows } = await sql<{ id: string }>`
    select id from (
      (select distinct property_id as id from offer where status = 'live' and property_id > ${report.after}::uuid
        order by 1 limit ${size})
      union
      (select distinct property_id from search_row where property_id > ${report.after}::uuid order by 1 limit ${size})
    ) t order by id limit ${size}`.execute(trx);
  const ids = rows.map((row) => row.id);
  const before = await marks(trx, ids);
  await buildSearchRows(trx, ids);
  const after = await marks(trx, ids);
  // Changes that still wait in the list are not mistakes.
  const waiting = await sql<{ propertyId: string }>`
    select property_id from search_change where property_id = any(${ids}::uuid[])`.execute(trx);
  const late = new Set(waiting.rows.map((row) => row.propertyId));
  const different = ids.filter((id) => before.get(id) !== after.get(id) && !late.has(id));
  report.checked += ids.length;
  // The first build fills an empty table, where everything would count.
  if (report.complete) {
    report.different += different.length;
    report.removed += different.filter((id) => !after.has(id)).length;
    report.ids.push(...different.slice(0, MOST_IDS - report.ids.length));
  }
  report.after = ids.at(-1) ?? report.after;
  if (ids.length < size) {
    report.done = true;
    report.complete = true;
  }
}

/** Builds every row before it ends, whatever was built today: the search reads nothing but the rows. */
export async function buildAllSearch(db: Db): Promise<void> {
  // A migration may change what a row says, which is not a mistake to report.
  await sql`update system_run set details = details - 'day' where name = ${NAME}`.execute(db);
  await rebuildSearch(db, Number.POSITIVE_INFINITY);
}

/** Once a day builds every row again, in groups, over as many runs as that needs. */
export async function rebuildSearch(db: Db, forMs = 40_000, size: number = settings.searchRows.group): Promise<void> {
  const until = Date.now() + forMs;
  const { rows } = await sql<{ day: string; details: Report | null }>`
    select current_date::text as day, (select details from system_run where name = ${NAME}) as details`.execute(db);
  const { day, details } = rows[0]!;
  let report = details?.day
    ? details
    : ({ day: "", after: "", done: true, checked: 0, different: 0, removed: 0, ids: [] } as Report);
  if (report.day !== day) {
    const start = "00000000-0000-0000-0000-000000000000";
    report = { ...report, day, after: start, done: false, checked: 0, different: 0, removed: 0, ids: [] };
  } else if (report.done) return;
  while (!report.done && Date.now() < until) {
    await db.transaction().execute(async (trx) => {
      await group(trx, report, size);
      await sql`
        insert into system_run (name, ran_at, details) values (${NAME}, now(), ${JSON.stringify(report)}::jsonb)
        on conflict (name) do update set ran_at = now(), details = excluded.details`.execute(trx);
    });
  }
  if (report.done && report.different) {
    console.error(JSON.stringify({ msg: "search rows were different", different: report.different, ids: report.ids }));
  }
}
