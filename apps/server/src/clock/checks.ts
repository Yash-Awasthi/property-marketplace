import { type Db, sql } from "../db.ts";
import { evaluateSeller } from "../publishing.ts";
import { BATCH } from "./shared.ts";

/** Hides offers whose seller's identity or registration has ended. */
export async function endOldChecks(db: Db): Promise<void> {
  const { rows } = await sql<{ sellerId: string }>`
    select distinct o.seller_id from offer o join verification v on v.account_id = o.seller_id
    where o.status = 'live' and v.result = 'passed' and v.expires_at <= now()
      and not exists (select 1 from verification n where n.account_id = v.account_id and n.kind = v.kind
        and n.result = 'passed' and (n.expires_at is null or n.expires_at > now()))
      and (v.kind = 'identity' or (o.seller_role = 'broker' and v.kind = 'rera_agent') or (o.seller_role = 'builder' and v.kind in ('business', 'rera_project')))
    limit ${BATCH}`.execute(db);
  for (const { sellerId } of rows) await db.transaction().execute((trx) => evaluateSeller(trx, sellerId));
}
