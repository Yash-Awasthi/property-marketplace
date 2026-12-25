import { type Db, now, sql } from "../db.ts";
import { announce } from "../live.ts";
import { notify } from "../notify.ts";
import { settings } from "../settings.ts";

/** One side answered and the other did not object in time, so the one answer counts. */
async function settleVisits(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const rows = await trx
      .updateTable("visit")
      .from("conversation")
      .whereRef("conversation.id", "=", "visit.conversationId")
      .where("visit.status", "=", "confirmed")
      .where("visit.saidAt", "<", sql<Date>`now() - make_interval(hours => ${settings.visits.objectHours})`)
      .set({
        status: sql<string>`case when coalesce(visit.buyer_said, visit.seller_said) = 'yes' then 'completed' else 'no_show' end`,
      })
      .returning(["visit.id", "visit.status", "visit.conversationId", "conversation.buyerId", "conversation.sellerId"])
      .execute();
    for (const visit of rows) {
      const members = [visit.buyerId, visit.sellerId];
      await trx.deleteFrom("visitShare").where("visitId", "=", visit.id).execute();
      await announce(trx, {
        type: "visit.changed",
        to: members,
        data: { conversationId: visit.conversationId, visitId: visit.id, status: visit.status },
      });
      for (const accountId of members) {
        const template = `visit_${visit.status}`;
        await notify(trx, accountId, "visits", template, `visit:${visit.id}:${template}`, {
          conversationId: visit.conversationId,
        });
      }
    }
  });
}

/** More than start within three hours of one run. */
const REMINDERS = 500;
const REMINDER_KEY = sql<string>`'soon:' || visit.id || ':' || floor(extract(epoch from visit.starts_at) * 1000)::bigint`;

export async function remindVisits(db: Db): Promise<void> {
  await settleVisits(db);
  const rows = await db
    .selectFrom("visit")
    .innerJoin("conversation", "conversation.id", "visit.conversationId")
    .where("visit.status", "=", "confirmed")
    .where("visit.startsAt", ">", now)
    .where("visit.startsAt", "<", sql<Date>`now() + interval '3 hours'`)
    .where(
      sql<boolean>`not exists (select 1 from notification n where n.account_id in (conversation.buyer_id, conversation.seller_id) and n.dedupe_key = ${REMINDER_KEY})`,
    )
    .select([
      "visit.id",
      "conversation.id as conversationId",
      "conversation.buyerId",
      "conversation.sellerId",
      REMINDER_KEY.as("key"),
    ])
    .orderBy("visit.startsAt")
    .limit(REMINDERS)
    .execute();
  for (const visit of rows) {
    await db.transaction().execute(async (trx) => {
      for (const accountId of [visit.buyerId, visit.sellerId]) {
        await notify(trx, accountId, "visits", "visit_soon", visit.key, {
          conversationId: visit.conversationId,
        });
      }
    });
  }
}
