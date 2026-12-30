import { type Db, slowly, sql } from "../db.ts";
import type { DB } from "../db-types.ts";
import { env } from "../env.ts";
import { enqueue } from "../jobs.ts";
import { deleteOldLogs } from "../log-files.ts";
import { type Part, RULES, tableName } from "../retention.ts";
import { deleteFrom, settings } from "../settings.ts";
import { recountStorage } from "../storage.ts";
import { quickly, removeFiles } from "../take-down.ts";

const TABLES = Object.keys(RULES) as (keyof DB)[];
const GROUP = 500;
/** Files of one job, so that it ends long before its time does. */
const TOGETHER = 40;
// In brackets, because a rule may hold an "or".
const free = (part: Part) => (part.held ? sql`(${part.held}) is not true` : sql`true`);
const due = (part: Part) => sql`(${part.due})`;

/** Whether rows of this table go, or are only counted by the dry run. */
function turnedOn(table: keyof DB): boolean {
  const rule = RULES[table];
  if ("keep" in rule) return false;
  return rule.always === true || deleteFrom.includes("all") || deleteFrom.includes(tableName(table));
}

/** One group in one transaction. Returns how many rows it had, and the files that they named. */
const endRows = (db: Db, table: keyof DB, part: Part) =>
  slowly(db, async (trx) => {
    // History tables refuse every other change.
    await sql`select set_config('app.retention', 'on', true)`.execute(trx);
    // A ctid is a place inside one part of a table, so in a table split by month it needs the part beside it.
    const picked = sql`picked as materialized (
      select r.tableoid as part, r.ctid as place from ${sql.table(table)} as r
      where ${due(part)} and ${free(part)} limit ${GROUP})`;
    const which = sql`r.ctid = any(array(select place from picked))
      and (r.tableoid, r.ctid) in (select part, place from picked) and ${due(part)} and ${free(part)}`;
    const back = sql`returning ${part.files ?? sql`null::text[]`} as files, ${part.owner ?? sql`null::uuid`} as owner`;
    const { rows } = await (part.set
      ? sql<{ files: string[] | null; owner: string | null }>`
            with ${picked} update ${sql.table(table)} as r set ${part.set} where ${which} ${back}`
      : sql<{ files: string[] | null; owner: string | null }>`
            with ${picked} delete from ${sql.table(table)} as r where ${which} ${back}`
    ).execute(trx);
    for (const owner of new Set(rows.map((row) => row.owner))) if (owner) await recountStorage(trx, owner);
    const files = rows.flatMap((row) => row.files ?? []);
    const groups: string[][] = [];
    for (let from = 0; from < files.length; from += TOGETHER) groups.push(files.slice(from, from + TOGETHER));
    // Saved with the rows that go, because nothing else names the files after them.
    for (const group of groups) await enqueue(trx, "files.remove", { files: group }, { startAfter: 10 });
    return { count: rows.length, groups };
  });

/** The files go after the transaction: the store takes longer than a transaction may stand still. */
async function endGroup(db: Db, table: keyof DB, part: Part): Promise<number> {
  const { count, groups } = await endRows(db, table, part);
  for (const files of groups) await quickly(() => removeFiles({ files }));
  return count;
}

/**
 * Ends what is older than its period, table by table, until the time for one run is used up.
 * The next run goes on where this one stopped.
 */
export async function deleteOldData(db: Db): Promise<void> {
  const known = new Set(["all", ...TABLES.map(tableName)]);
  const wrong = deleteFrom.filter((name) => !known.has(name));
  if (wrong.length) throw new Error(`DELETE_FROM names no table: ${wrong.join(", ")}`);

  const { rows } = await sql<{ marker: string | null; stayed: number | null }>`
    select marker, (details ->> 'stayed')::int as stayed from system_run where name = 'retention'`.execute(db);
  const first = Math.max(0, TABLES.indexOf(rows[0]?.marker as keyof DB));
  const ends = Date.now() + settings.retentionMinutes * 60_000;
  const counts: Record<string, number> = {};
  const failures: unknown[] = [];
  let next: string | null = null;

  for (const table of [...TABLES.slice(first), ...TABLES.slice(0, first)]) {
    const rule = RULES[table];
    if ("keep" in rule || !turnedOn(table)) continue;
    if (Date.now() >= ends) {
      next = table;
      break;
    }
    try {
      for (const part of rule.parts) {
        for (let count = GROUP; count === GROUP && Date.now() < ends; ) {
          count = await endGroup(db, table, part);
          if (count) counts[tableName(table)] = (counts[tableName(table)] ?? 0) + count;
        }
      }
    } catch (error) {
      // One table must not keep all others.
      console.error(`old rows of ${tableName(table)} not deleted`, error);
      failures.push(error);
    }
    if (Date.now() >= ends) {
      next = table;
      break;
    }
  }

  // Runs in a row that ended at the same table.
  const stayed = !next ? 0 : next === rows[0]?.marker ? (rows[0].stayed ?? 1) + 1 : 1;
  const result = JSON.stringify({ deleted: counts, stayed });
  await sql`
    insert into system_run (name, ran_at, marker, details) values ('retention', now(), ${next}, ${result}::jsonb)
    on conflict (name) do update set marker = excluded.marker, details = system_run.details || excluded.details`.execute(
    db,
  );
  if (Object.keys(counts).length) console.log(JSON.stringify({ msg: "old rows deleted", deleted: counts, next }));
  if (env.LOG_DIR) await deleteOldLogs(env.LOG_DIR, env.LOG_DAYS);
  if (failures.length) throw new AggregateError(failures, `${failures.length} tables were not cleaned`);
}

/** Past this many the exact number does not matter for the decision to turn a table on. */
const ENOUGH = 10_000;

export interface Due {
  table: string;
  due: number;
  held: number;
  state: string;
}

/** What the next run would end. Changes nothing. */
export async function countOldData(db: Db): Promise<Due[]> {
  const list: Due[] = [];
  for (const table of TABLES) {
    const rule = RULES[table];
    if ("keep" in rule) {
      list.push({ table: tableName(table), due: 0, held: 0, state: `kept: ${rule.keep}` });
      continue;
    }
    const total = { due: 0, held: 0 };
    for (const part of rule.parts) {
      const { rows } = await slowly(db, (trx) =>
        sql<{ due: number; held: number }>`
          select count(*) filter (where free)::int as due, count(*) filter (where not free)::int as held
          from (select ${free(part)} as free from ${sql.table(table)} as r where ${due(part)} limit ${ENOUGH}) x`.execute(
          trx,
        ),
      );
      total.due += rows[0]!.due;
      total.held += rows[0]!.held;
    }
    list.push({ table: tableName(table), ...total, state: turnedOn(table) ? "on" : "only counted" });
  }
  return list;
}
