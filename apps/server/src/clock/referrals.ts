import { type Db, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { BATCH } from "./shared.ts";

/** A partner who did not answer in time is told to the buyer, and the request ends. */
export async function endUnansweredReferrals(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ id: string; accountId: string }>`
      update referral set status = 'cancelled'
      where id in (
        select id from referral
        where status = 'requested' and sent_at is not null and answer_ends_at <= now()
        order by answer_ends_at limit ${BATCH} for update skip locked
      )
      returning id, account_id`.execute(trx);
    for (const { id, accountId } of rows) {
      await notify(trx, accountId, "messages", "referral_no_answer", `referral-late:${id}`);
    }
  });
}
