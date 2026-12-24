import { type Db, now, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { evaluateOffer } from "../publishing.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

const LAND_CHECKS = ["live_video", "site_visit"] as const;
const soon = sql<Date>`now() + interval '3 hours'`;

/** Reminds both sides of an accepted live check. */
async function remindAppointments(db: Db): Promise<void> {
  const videos = await db
    .selectFrom("liveVideoCheck as c")
    .innerJoin("offer", "offer.id", "c.offerId")
    .where("c.result", "=", "pending")
    .where("c.cancelledAt", "is", null)
    .where("c.acceptedAt", "is not", null)
    .where("c.scheduledAt", ">", now)
    .where("c.scheduledAt", "<", soon)
    .where("offer.status", "in", ["draft", "checking", "live", "paused"])
    .select(["c.id", "c.scheduledAt", "c.offerId", "offer.sellerId", "c.reviewerId as staffId"])
    .execute();
  const visits = await db
    .selectFrom("siteVisit as c")
    .innerJoin("offer", "offer.id", "c.offerId")
    .where("c.visitedAt", "is", null)
    .where("c.cancelledAt", "is", null)
    .where("c.acceptedAt", "is not", null)
    .where("c.scheduledAt", ">", now)
    .where("c.scheduledAt", "<", soon)
    .where("offer.status", "in", ["draft", "checking", "live", "paused"])
    .select(["c.id", "c.scheduledAt", "c.offerId", "offer.sellerId", "c.staffId"])
    .execute();
  for (const [template, rows] of [
    ["video_soon", videos],
    ["visit_soon", visits],
  ] as const) {
    for (const row of rows) {
      await db.transaction().execute(async (trx) => {
        for (const accountId of [row.sellerId, row.staffId!]) {
          const dedupe = `${template}:${row.id}:${row.scheduledAt!.getTime()}`;
          await notify(trx, accountId, "visits", template, dedupe, { offerId: row.offerId });
        }
      });
    }
  }
}

/** Tells the seller before a live check ends. */
async function warnEndingChecks(db: Db): Promise<void> {
  const rows = await db
    .selectFrom("offerCheck")
    .innerJoin("offer", "offer.id", "offerCheck.offerId")
    .where("offerCheck.kind", "in", LAND_CHECKS)
    .where("offerCheck.result", "=", "passed")
    .where("offerCheck.expiresAt", ">", now)
    .where("offerCheck.expiresAt", "<", sql<Date>`now() + make_interval(days => ${settings.checkReminderDays})`)
    .where("offer.status", "in", ["draft", "checking", "live", "paused"])
    .select(["offer.id as offerId", "offer.sellerId", "offerCheck.kind", "offerCheck.expiresAt"])
    .execute();
  for (const row of rows) {
    await db
      .transaction()
      .execute((trx) =>
        notify(
          trx,
          row.sellerId,
          "offers",
          "check_ends_soon",
          `check_ends:${row.offerId}:${row.kind}:${row.expiresAt!.getTime()}`,
          { offerId: row.offerId },
        ),
      );
  }
}

/** Hides land whose live check has ended. */
async function endLandChecks(db: Db): Promise<void> {
  const rows = await db
    .selectFrom("offerCheck")
    .innerJoin("offer", "offer.id", "offerCheck.offerId")
    .where("offerCheck.kind", "in", LAND_CHECKS)
    .where("offerCheck.result", "=", "passed")
    .where("offerCheck.expiresAt", "<=", now)
    .where("offer.status", "=", "live")
    .select("offer.id")
    .distinct()
    .limit(BATCH)
    .execute();
  for (const { id } of rows) await db.transaction().execute((trx) => evaluateOffer(trx, id));
}

export async function checkLandAppointments(db: Db): Promise<void> {
  await remindAppointments(db);
  await warnEndingChecks(db);
  await endLandChecks(db);
}
