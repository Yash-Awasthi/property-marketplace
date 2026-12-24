import { type Db, now, sql } from "../db.ts";
import { announce } from "../live.ts";
import { notify } from "../notify.ts";

/** A call nobody answered in a minute is a missed call, even if the caller's browser closed. */
export async function endUnansweredCalls(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const rows = await trx
      .updateTable("callRecord")
      .set({ outcome: "missed", endedAt: now })
      .where("outcome", "=", "ringing")
      .where("startedAt", "<", sql<Date>`now() - interval '1 minute'`)
      .returning(["id", "conversationId", "startedBy"])
      .execute();
    for (const call of rows) {
      const chat = await trx
        .selectFrom("conversation")
        .where("id", "=", call.conversationId)
        .select(["buyerId", "sellerId"])
        .executeTakeFirstOrThrow();
      const other = chat.buyerId === call.startedBy ? chat.sellerId : chat.buyerId;
      await notify(trx, other, "messages", "missed_call", `call:${call.id}`, { conversationId: call.conversationId });
      await announce(trx, {
        type: "call.changed",
        to: [chat.buyerId, chat.sellerId],
        data: { conversationId: call.conversationId, callId: call.id, outcome: "missed", ended: true },
      });
    }
  });
}
