import { type Db, now, sql } from "../db.ts";
import { sendOutside } from "../senders.ts";
import { noticeText } from "../templates.ts";
import { BATCH } from "./shared.ts";

/** Sends waiting notices that leave the site. Each is locked, so two workers never send one twice. */
export async function sendNotices(db: Db): Promise<number> {
  let sent = 0;
  for (; sent < BATCH; sent++) {
    const more = await db.transaction().execute(async (trx) => {
      const notice = await trx
        .selectFrom("notification")
        .innerJoin("account", "account.id", "notification.accountId")
        .where("notification.sentAt", "is", null)
        .where("notification.createdAt", ">", sql<Date>`now() - interval '1 day'`)
        .where("notification.attempts", "<", 5)
        .where((eb) => eb.or([eb("notification.nextTryAt", "is", null), eb("notification.nextTryAt", "<=", now)]))
        .select([
          "notification.id",
          "notification.accountId",
          "notification.channel",
          "notification.template",
          "account.language",
        ])
        .orderBy("notification.createdAt")
        .limit(1)
        .forUpdate("notification")
        .skipLocked()
        .executeTakeFirst();
      if (!notice) return false;
      await trx.updateTable("notification").set({ sentAt: now }).where("id", "=", notice.id).execute();
      await sendOutside(trx, {
        accountId: notice.accountId,
        channel: notice.channel,
        template: notice.template,
        text: noticeText(notice.template, notice.language),
        url: `/${notice.language}/account/notices`,
      }).catch(async (error) => {
        console.error("notice not sent", notice.id, (error as Error).message);
        // 1, 4, 16 and 64 minutes later, then it is given up and counted for the person on call.
        await trx
          .updateTable("notification")
          .set((eb) => ({
            sentAt: null,
            attempts: eb("attempts", "+", 1),
            nextTryAt: sql`now() + make_interval(mins => power(4, attempts)::int)`,
          }))
          .where("id", "=", notice.id)
          .execute();
      });
      return true;
    });
    if (!more) break;
  }
  return sent;
}
