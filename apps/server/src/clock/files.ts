import { type Db, sql } from "../db.ts";
import { enqueue, mediaJob } from "../jobs.ts";
import { BATCH } from "./shared.ts";

/** A file whose check kept failing, for example while the scanner was away, is tried again. One that waits for a person is not. */
export async function checkFilesAgain(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    for (const [table, key] of [
      ["media", "mediaId"],
      ["document", "documentId"],
    ] as const) {
      const { rows } = await sql<{ id: string; kind: string }>`
        select f.id, f.kind from ${sql.table(table)} f
        where f.state = 'checking' and to_jsonb(f) ->> 'screening' is null and f.created_at < now() - interval '30 minutes'
          and not exists (select 1 from pgboss.job j where j.name like '%.process' and j.state in ('created', 'retry', 'active') and j.data ->> ${key} = f.id::text)
        order by f.created_at limit ${BATCH}`.execute(trx);
      for (const { id, kind } of rows) {
        if (table === "media") await enqueue(trx, mediaJob(kind), { mediaId: id });
        else await enqueue(trx, "document.process", { documentId: id });
      }
    }
  });
}
