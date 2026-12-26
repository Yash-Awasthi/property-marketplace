import { bySystem } from "./acting.ts";
import { sql, type Trx } from "./db.ts";

/** Taken before any report about the subject is locked, so two changes cannot wait for each other. */
export const lockSubject = (trx: Trx, subjectId: string | null) =>
  subjectId ? sql`select pg_advisory_xact_lock(hashtext(${subjectId}))`.execute(trx) : undefined;

/** The open reports about one thing are one group. Its head is the one that is due first. */
export const regroup = bySystem(groupAgain);
async function groupAgain(trx: Trx, type: string, subjectId: string | null) {
  if (!subjectId) return;
  await sql`
    with waiting as (
      select id, first_value(id) over (order by resolve_by, number) as head from complaint
      where subject_type = ${type} and subject_id = ${subjectId} and resolved_at is null
    )
    update complaint c set group_id = nullif(w.head, c.id) from waiting w
    where c.id = w.id and c.group_id is distinct from nullif(w.head, c.id)`.execute(trx);
}
