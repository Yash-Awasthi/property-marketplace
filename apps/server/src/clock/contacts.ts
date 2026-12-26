import { decrypt, newToken, sha256 } from "../crypto.ts";
import { type Db, now, sql } from "../db.ts";
import { markTold, tellOld } from "../modules/identity.ts";
import { notify } from "../notify.ts";
import { REACHABLE } from "../restriction.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

const { tellTries } = settings.contactStop;
const timeToTell = sql<boolean>`confirmed_at <= now() - (tell_tries + 1) * (interval '24 hours' / ${tellTries})`;

/**
 * Changes whose old contact has not heard yet, because the program stopped or no message left.
 * One more try for each share of a day, each with a new link, and then the change is stopped.
 */
async function tellAgain(db: Db): Promise<void> {
  const due = await db
    .selectFrom("contactChange")
    .where("waitingUntil", "is not", null)
    .where("toldAt", "is", null)
    .where("stoppedAt", "is", null)
    .where("doneAt", "is", null)
    .where(timeToTell)
    .select("id")
    .orderBy("confirmedAt")
    .limit(BATCH)
    .execute();
  for (const { id } of due) {
    const token = newToken();
    const row = await db
      .updateTable("contactChange")
      .from("account")
      .whereRef("account.id", "=", "contactChange.accountId")
      .set((eb) => ({ stopHash: sha256(token), tellTries: eb("contactChange.tellTries", "+", 1) }))
      .where("contactChange.id", "=", id)
      .where("toldAt", "is", null)
      .where("stoppedAt", "is", null)
      .where("doneAt", "is", null)
      .where(timeToTell)
      .returning([
        "accountId",
        "account.phoneEncrypted",
        "account.emailEncrypted",
        "account.language",
        "account.noticeLanguage",
        sql<boolean>`tell_tries >= ${tellTries} or confirmed_at <= now() - interval '24 hours'`.as("last"),
      ])
      .executeTakeFirst();
    if (!row) continue;
    const told = await tellOld(db, {
      token,
      language: row.noticeLanguage ?? row.language,
      old: {
        phone: row.phoneEncrypted && decrypt(row.phoneEncrypted),
        email: row.emailEncrypted && decrypt(row.emailEncrypted),
      },
    });
    if (told) await db.transaction().execute((trx) => markTold(trx, id));
    else if (row.last) {
      await db.transaction().execute(async (trx) => {
        const stopped = await trx
          .updateTable("contactChange")
          .set({ stoppedAt: now })
          .where("id", "=", id)
          .where("toldAt", "is", null)
          .where("doneAt", "is", null)
          .returning("id")
          .executeTakeFirst();
        if (stopped) await notify(trx, row.accountId, "security", "contact_not_told", `${id}:not-told`);
      });
    }
  }
}

/** Makes the changes of contact that nobody stopped in time. */
export async function finishContactChanges(db: Db): Promise<void> {
  await tellAgain(db);
  const due = await db
    .selectFrom("contactChange")
    .where("waitingUntil", "<=", now)
    .where("toldAt", "is not", null)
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
            // The browsers of whoever had the old contact are strangers again.
            browserEpoch: sql<number>`browser_epoch + 1`,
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
