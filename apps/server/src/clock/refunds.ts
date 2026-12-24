import { type Db, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { BATCH } from "./shared.ts";

/** Refunds a plan by itself when a check took longer than the plan promised. */
export async function refundBrokenPromises(db: Db): Promise<void> {
  const { rows } = await sql<{ paymentId: string; accountId: string; amount: number }>`
    select distinct on (p.id) p.id as payment_id, s.account_id, p.amount_paise as amount
    from subscription s
    join payment p on p.subscription_id = s.id and p.status = 'paid'
    join offer o on o.seller_id = s.account_id and o.status = 'checking'
    join offer_check c on c.offer_id = o.id and c.result = 'pending' and c.kind in ('location', 'words', 'tribal_land', 'rera', 'authority')
      and c.reason is distinct from 'not_started'
    where s.ends_at > now()
      and (s.terms_copy -> 'promises' ->> 'checkHours')::int is not null
      and c.updated_at < now() - make_interval(hours => (s.terms_copy -> 'promises' ->> 'checkHours')::int)
      and c.updated_at >= s.starts_at
      and not exists (select 1 from refund r where r.payment_id = p.id and r.status <> 'failed')
    limit ${BATCH}`.execute(db);
  for (const row of rows) {
    await db.transaction().execute(async (trx) => {
      await trx
        .insertInto("refund")
        .values({
          paymentId: row.paymentId,
          amountPaise: row.amount,
          reason: "A check took longer than the plan promised",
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
