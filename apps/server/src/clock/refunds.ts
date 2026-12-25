import { type Db, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { BATCH } from "./shared.ts";

const REASON = "A check took longer than the plan promised";

/** Refunds a plan by itself when a check took longer than the plan promised: what was not given back before. */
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
    where s.ends_at > now()
      and (s.terms_copy -> 'promises' ->> 'checkHours')::int is not null
      and c.updated_at < now() - make_interval(hours => (s.terms_copy -> 'promises' ->> 'checkHours')::int)
      and c.updated_at >= s.starts_at
      -- A company sends no sum below one rupee.
      and left_over.paise >= 100
      and not exists (select 1 from refund r where r.payment_id = p.id and r.reason = ${REASON})
    limit ${BATCH}`.execute(db);
  for (const row of rows) {
    await db.transaction().execute(async (trx) => {
      await trx
        .insertInto("refund")
        .values({
          paymentId: row.paymentId,
          amountPaise: row.amount,
          reason: REASON,
          automatic: true,
          dueAt: sql`now() + interval '7 days'`,
        })
        .execute();
      await notify(trx, row.accountId, "offers", "refund_started", `refund:${row.paymentId}`, {
        paymentId: row.paymentId,
      });
    });
  }
}
