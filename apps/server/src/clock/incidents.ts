import { type Db, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { BATCH } from "./shared.ts";

/** Tells everyone on an incident's list. The mark and the notice are saved together, so nobody hears twice. */
export async function tellIncidentPeople(db: Db): Promise<void> {
  for (let round = 0; round < 20; round++) {
    const more = await db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ incidentId: string; accountId: string }>`
        update data_incident_person p set told_at = now()
        from (
          select q.incident_id, q.account_id from data_incident_person q join data_incident i on i.id = q.incident_id
          where q.told_at is null and i.tell_people_at is not null
          limit ${BATCH} for update of q skip locked
        ) next
        where p.incident_id = next.incident_id and p.account_id = next.account_id
        returning p.incident_id, p.account_id`.execute(trx);
      for (const row of rows) {
        await notify(trx, row.accountId, "security", "data_incident", `incident:${row.incidentId}`);
      }
      return rows.length === BATCH;
    });
    if (!more) return;
  }
}
