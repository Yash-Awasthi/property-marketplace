import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Db, sql } from "../db.ts";
import { env } from "../env.ts";

/**
 * Writes every account deletion next to the backups, so a restore can apply it again. An id alone tells nothing.
 * The marker is the time up to which all are written, so a worker that was away leaves no gap. It lies in the
 * folder itself, because another server may have written to another one.
 */
export async function listDeletions(db: Db, dir = env.BACKUP_DIR): Promise<void> {
  if (!dir) return;
  // Without the mount the path is a plain folder on this server, and a list there is lost with it.
  if (!existsSync(join(dir, "runs"))) throw new Error(`${dir} is not a backup folder`);
  const folder = join(dir, "deleted");
  const marker = join(folder, "upto");
  // A new or emptied place for backups has none and needs the whole list again.
  const from = existsSync(marker) ? await readFile(marker, "utf8") : null;
  // A deletion carries the time its transaction began, so ten minutes are read again.
  const { rows } = await sql<{ upto: string; ids: string[] }>`
    select now()::text as upto, coalesce(array_agg(id), '{}') as ids from account
    where status = 'deleted' and deleted_at > coalesce(${from}::timestamptz, '-infinity') - interval '10 minutes'`.execute(
    db,
  );
  const { upto, ids } = rows[0]!;
  await mkdir(folder, { recursive: true });
  for (const id of ids) await writeFile(join(folder, id), "", { flag: "a" });
  await writeFile(`${marker}.part`, upto, { flush: true });
  await rename(`${marker}.part`, marker);
}
