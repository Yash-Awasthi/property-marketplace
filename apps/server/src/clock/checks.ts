import { type Db, sql } from "../db.ts";
import { speaksFor } from "../office.ts";
import { evaluateOffer, evaluateSeller } from "../publishing.ts";
import { BATCH } from "./shared.ts";

/** Hides offers whose seller's identity or registration, or whose own visit or call, has ended. */
export async function endOldChecks(db: Db): Promise<void> {
  const { rows } = await sql<{ sellerId: string }>`
    select distinct o.seller_id from offer o join verification v on ${speaksFor}
    where o.status = 'live' and v.result = 'passed' and v.expires_at <= now()
      and not exists (select 1 from verification n where n.account_id = v.account_id and n.organisation_id is not distinct from v.organisation_id and n.kind = v.kind
        and n.result = 'passed' and (n.expires_at is null or n.expires_at > now()))
      and (v.kind = 'identity' or (o.seller_role = 'broker' and v.kind = 'rera_agent') or (o.seller_role = 'builder' and v.kind in ('business', 'rera_project')))
    limit ${BATCH}`.execute(db);
  for (const { sellerId } of rows) await db.transaction().execute((trx) => evaluateSeller(trx, sellerId));

  // Looked at for a week after the end, because an offer may stay public on another check.
  const ended = await sql<{ id: string }>`
    select o.id from offer o where o.status = 'live' and exists (
      select 1 from (
        select offer_id, result, expires_at from site_visit union all select offer_id, result, expires_at from live_video_check
      ) c where c.offer_id = o.id and c.result = 'passed' and c.expires_at between now() - interval '7 days' and now())
    limit ${BATCH}`.execute(db);
  for (const { id } of ended.rows) await db.transaction().execute((trx) => evaluateOffer(trx, id));

  // The pin counts as seen by our staff only as long as a visit is valid.
  await sql`
    update property p set location_from = 'map', updated_at = now()
    where p.location_from = 'site_visit' and not exists (
      select 1 from site_visit s join offer o on o.id = s.offer_id
      where o.property_id = p.id and s.result = 'passed' and coalesce(s.expires_at > now(), true))`.execute(db);
}
