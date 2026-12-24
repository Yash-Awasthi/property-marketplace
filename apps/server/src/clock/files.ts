import { type Db, sql } from "../db.ts";
import { enqueue } from "../jobs.ts";
import { BATCH } from "./shared.ts";

/** A file whose check kept failing, for example while the scanner was away, is tried again. */
export async function checkFilesAgain(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    for (const [table, job, key] of [
      ["media", "media.process", "mediaId"],
      ["document", "document.process", "documentId"],
    ] as const) {
      const { rows } = await sql<{ id: string }>`
        select f.id from ${sql.table(table)} f
        where f.state = 'checking' and f.created_at < now() - interval '30 minutes'
          and not exists (select 1 from pgboss.job j where j.name = ${job} and j.state in ('created', 'retry', 'active') and j.data ->> ${key} = f.id::text)
        order by f.created_at limit ${BATCH}`.execute(trx);
      for (const { id } of rows) {
        if (job === "media.process") await enqueue(trx, job, { mediaId: id });
        else await enqueue(trx, job, { documentId: id });
      }
    }
  });
}
