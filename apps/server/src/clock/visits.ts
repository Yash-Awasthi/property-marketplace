import { type Db, now, sql } from "../db.ts";
import { notify } from "../notify.ts";

export async function remindVisits(db: Db): Promise<void> {
  const rows = await db
    .selectFrom("visit")
    .innerJoin("conversation", "conversation.id", "visit.conversationId")
    .where("visit.status", "=", "confirmed")
    .where("visit.startsAt", ">", now)
    .where("visit.startsAt", "<", sql<Date>`now() + interval '3 hours'`)
    .select([
      "visit.id",
      "visit.startsAt",
      "conversation.id as conversationId",
      "conversation.buyerId",
      "conversation.sellerId",
    ])
    .execute();
  for (const visit of rows) {
    await db.transaction().execute(async (trx) => {
      for (const accountId of [visit.buyerId, visit.sellerId]) {
        await notify(trx, accountId, "visits", "visit_soon", `soon:${visit.id}:${visit.startsAt.getTime()}`, {
          conversationId: visit.conversationId,
        });
      }
    });
  }
}
