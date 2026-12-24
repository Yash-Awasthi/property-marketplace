import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Db, sql } from "../db.ts";
import { env } from "../env.ts";

/** Writes new account deletions next to the backups, so a restore can apply them again. An id alone tells nothing. */
export async function listDeletions(db: Db, dir = env.BACKUP_DIR): Promise<void> {
  if (!dir) return;
  const rows = await db
    .selectFrom("account")
    .where("status", "=", "deleted")
    .where("deletedAt", ">", sql<Date>`now() - interval '2 days'`)
    .select("id")
    .execute();
  if (!rows.length) return;
  await mkdir(join(dir, "deleted"), { recursive: true });
  for (const { id } of rows) await writeFile(join(dir, "deleted", id), "", { flag: "a" });
}
