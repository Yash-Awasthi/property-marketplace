import { type Db, now, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { settings } from "../settings.ts";

/** Warns every administrator when most of a legal deadline has passed. */
export async function raiseLateComplaints(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const late = await trx
      .updateTable("complaint")
      .set({ escalatedAt: now })
      .where("resolvedAt", "is", null)
      .where("escalatedAt", "is", null)
      .where((eb) =>
        eb.or([
          eb(now, ">=", sql<Date>`created_at + (resolve_by - created_at) * ${settings.complaint.escalateAt}::float`),
          eb.and([
            eb("acknowledgedAt", "is", null),
            eb(
              now,
              ">=",
              sql<Date>`created_at + (acknowledge_by - created_at) * ${settings.complaint.escalateAt}::float`,
            ),
          ]),
        ]),
      )
      .returning(["id", "number"])
      .execute();
    if (!late.length) return;
    const admins = await trx.selectFrom("accountRole").where("role", "=", "admin").select("accountId").execute();
    for (const { id, number } of late) {
      for (const { accountId } of admins)
        await notify(trx, accountId, "complaints", "complaint_late", `late:${id}`, { number });
    }
  });
}
