import { type Db, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { askRefund, endPlan } from "../payments.ts";
import { BATCH } from "./shared.ts";

const REASON = "A check took longer than the plan promised";

/**
 * Since when staff have had to act on this check. Only that time counts: a paper from the day it came, and the yes
 * of an owner from the day their title was approved. While the seller or an owner has to act there is no such day.
 */
const staffSince = sql`(select case when c.kind <> 'authority' then c.updated_at
  when c.reason = 'with_reviewer' then (
    select min(greatest(c.updated_at, case when a.kind = 'owner_consent' then title.checked_at else a.created_at end))
    from authority a
    left join lateral (select max(w.checked_at) as checked_at from authority w join offer wo on wo.id = w.offer_id
      where w.kind = 'title' and w.result = 'passed' and w.revoked_at is null and wo.property_id = o.property_id
        and wo.status <> 'removed'
        and (w.granted_by = a.granted_by or (wo.seller_role = 'owner' and wo.seller_id = a.granted_by))) title on true
    where a.offer_id = o.id and a.result = 'pending' and a.revoked_at is null
      and (a.kind <> 'owner_consent' or title.checked_at is not null)) end as at)`;

/**
 * Refunds a plan by itself when a check took longer than the plan promised: what was not given back before.
 * All of its money is then on the way back, so the plan ends.
 */
export async function refundBrokenPromises(db: Db): Promise<void> {
  const { rows } = await sql<{ paymentId: string; accountId: string; amount: number }>`
    select distinct on (p.id) p.id as payment_id, s.account_id, left_over.paise::float8 as amount
    from subscription s
    join payment p on p.subscription_id = s.id and p.status = 'paid' and p.second_of is null
    cross join lateral (select p.amount_paise - coalesce(sum(r.amount_paise), 0) as paise
      from refund r where r.payment_id = p.id and r.status <> 'failed') left_over
    join offer o on o.seller_id = s.account_id and o.status = 'checking'
    join offer_check c on c.offer_id = o.id and c.result = 'pending' and c.kind in ('location', 'words', 'tribal_land', 'rera', 'authority')
      and c.reason is distinct from 'not_started'
    cross join lateral ${staffSince} waited
    where s.ends_at > now()
      and (s.terms_copy -> 'promises' ->> 'checkHours')::int is not null
      and waited.at < now() - make_interval(hours => (s.terms_copy -> 'promises' ->> 'checkHours')::int)
      and waited.at >= s.starts_at
      -- A company sends no sum below one rupee.
      and left_over.paise >= 100
      and not exists (select 1 from refund r where r.payment_id = p.id and r.reason = ${REASON})
    limit ${BATCH}`.execute(db);
  const failures: unknown[] = [];
  for (const row of rows) {
    await db
      .transaction()
      .execute(async (trx) => {
        await askRefund(trx, row.paymentId, row.amount, REASON);
        await endPlan(trx, row.paymentId);
        await notify(trx, row.accountId, "offers", "refund_started", `refund:${row.paymentId}`, {
          paymentId: row.paymentId,
        });
      })
      .catch((error) => failures.push(error));
  }
  if (failures.length) throw new AggregateError(failures, `${failures.length} plans could not be refunded`);
}
