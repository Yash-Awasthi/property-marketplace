import { type Db, now, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { evaluateOffer } from "../publishing.ts";
import { settings } from "../settings.ts";

const ended = sql<boolean>`coalesce(ends_at, created_at + make_interval(days => ${settings.ownerRequests.endDays})) <= now()`;

/** Closes requests no owner answered in time, and forgets the numbers of all that are over. */
export async function endOwnerRequests(db: Db): Promise<void> {
  const due = await db
    .selectFrom("authority")
    .where("kind", "=", "owner_consent")
    .where("result", "=", "pending")
    .where("grantedBy", "is", null)
    .where("revokedAt", "is", null)
    .where(ended)
    .select("id")
    .limit(500)
    .execute();
  for (const { id } of due) {
    await db.transaction().execute(async (trx) => {
      const row = await trx
        .updateTable("authority")
        .set({ result: "expired", note: "request_ended", ownerContactHash: null, checkedAt: now })
        .where("id", "=", id)
        // The owner may have answered since the list was read.
        .where("grantedBy", "is", null)
        .where("result", "=", "pending")
        .returning("offerId")
        .executeTakeFirst();
      if (!row) return;
      const { sellerId } = await trx
        .selectFrom("offer")
        .where("id", "=", row.offerId)
        .select("sellerId")
        .executeTakeFirstOrThrow();
      await notify(trx, sellerId, "offers", "owner_request_ended", `request-ended:${id}`, { offerId: row.offerId });
      await evaluateOffer(trx, row.offerId);
    });
  }
  await db
    .updateTable("authority")
    .set({ ownerContactHash: null })
    .where("ownerContactHash", "is not", null)
    .where(ended)
    .execute();
}
