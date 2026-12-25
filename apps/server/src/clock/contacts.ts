import { type Db, now, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { REACHABLE } from "../restriction.ts";
import { BATCH } from "./shared.ts";

/** Makes the changes of contact that nobody stopped in time. */
export async function finishContactChanges(db: Db): Promise<void> {
  const due = await db
    .selectFrom("contactChange")
    .where("waitingUntil", "<=", now)
    .where("stoppedAt", "is", null)
    .where("doneAt", "is", null)
    .select("id")
    .orderBy("waitingUntil")
    .limit(BATCH)
    .execute();
  for (const { id } of due) {
    const stop = () => db.updateTable("contactChange").set({ stoppedAt: now }).where("id", "=", id).execute();
    try {
      await db.transaction().execute(async (trx) => {
        const row = await trx
          .selectFrom("contactChange")
          .innerJoin("account", "account.id", "contactChange.accountId")
          .where("contactChange.id", "=", id)
          .where("stoppedAt", "is", null)
          .where("doneAt", "is", null)
          .select(["accountId", "kind", "newHash", "newEncrypted", "account.status"])
          .forUpdate()
          .executeTakeFirst();
        if (!row) return;
        if (!REACHABLE.includes(row.status)) {
          await trx.updateTable("contactChange").set({ stoppedAt: now }).where("id", "=", id).execute();
          return;
        }
        const phone = row.kind === "phone";
        await trx
          .updateTable("account")
          .set({
            [phone ? "phoneHash" : "emailHash"]: row.newHash,
            [phone ? "phoneEncrypted" : "emailEncrypted"]: row.newEncrypted,
          })
          .where("id", "=", row.accountId)
          .execute();
        await trx.updateTable("contactChange").set({ doneAt: sql`now()` }).where("id", "=", id).execute();
        await notify(trx, row.accountId, "security", "contact_changed", `${id}:changed`);
      });
    } catch (error) {
      // Another account took the contact while this one waited.
      if ((error as { code?: string }).code !== "23505") throw error;
      await stop();
    }
  }
}
