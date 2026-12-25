import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Db, sql } from "../db.ts";
import { env } from "../env.ts";

/**
 * Writes every account deletion next to the backups, so a restore can apply it again. An id alone tells nothing.
 * The marker is the time up to which all are written, so a worker that was away leaves no gap.
 */
export async function listDeletions(db: Db, dir = env.BACKUP_DIR): Promise<void> {
  if (!dir) return;
  const folder = join(dir, "deleted");
  // A new or emptied place for backups needs the whole list again.
  const fresh = !existsSync(folder);
  // A deletion carries the time its transaction began, so ten minutes are read again.
  const { rows } = await sql<{ upto: string; ids: string[] }>`
    select now()::text as upto, coalesce(array_agg(id), '{}') as ids from account
    where status = 'deleted' and deleted_at > coalesce(
      case when ${fresh} then null else (select marker::timestamptz from system_run where name = 'deletions') end,
      '-infinity') - interval '10 minutes'`.execute(db);
  const { upto, ids } = rows[0]!;
  await mkdir(folder, { recursive: true });
  for (const id of ids) await writeFile(join(folder, id), "", { flag: "a" });
  await sql`
    insert into system_run (name, ran_at, marker) values ('deletions', now(), ${upto})
    on conflict (name) do update set marker = excluded.marker`.execute(db);
}
