import { type Db, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { setStatus } from "../publishing.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

/** Asks sellers whether a property is still available, hides it if they do not answer, and later ends it. */
export async function reviewAvailability(db: Db): Promise<void> {
  const soon = await db
    .selectFrom("offer")
    .where("status", "=", "live")
    .where("availabilityConfirmedAt", "<", sql<Date>`now() - make_interval(days => ${settings.reconfirmDays - 2})`)
    .where("availabilityConfirmedAt", ">=", sql<Date>`now() - make_interval(days => ${settings.reconfirmDays})`)
    .select(["id", "sellerId", "availabilityConfirmedAt"])
    .limit(BATCH)
    .execute();
  for (const offer of soon) {
    const round = offer.availabilityConfirmedAt!.getTime();
    await db.transaction().execute((trx) =>
      notify(trx, offer.sellerId, "offers", "confirm_available", `confirm:${offer.id}:${round}`, {
        offerId: offer.id,
      }),
    );
  }
  for (const [from, to, days, template] of [
    ["live", "paused", settings.reconfirmDays, "offer_paused"],
    ["paused", "expired", settings.reconfirmDays + settings.expireAfterPausedDays, "offer_expired"],
  ] as const) {
    const late = await db
      .selectFrom("offer")
      .where("status", "=", from)
      .where("availabilityConfirmedAt", "<", sql<Date>`now() - make_interval(days => ${days})`)
      .select("id")
      .limit(BATCH)
      .execute();
    for (const { id } of late) {
      await db.transaction().execute(async (trx) => {
        // The seller may have confirmed a moment ago.
        const still = await trx
          .selectFrom("offer")
          .where("id", "=", id)
          .where("status", "=", from)
          .where("availabilityConfirmedAt", "<", sql<Date>`now() - make_interval(days => ${days})`)
          .select(["sellerId", "availabilityConfirmedAt"])
          .forUpdate()
          .executeTakeFirst();
        if (!still) return;
        await setStatus(trx, id, to, "not_confirmed");
        await notify(
          trx,
          still.sellerId,
          "offers",
          template,
          `${to}:${id}:${still.availabilityConfirmedAt!.getTime()}`,
          { offerId: id },
        );
      });
    }
  }
}
