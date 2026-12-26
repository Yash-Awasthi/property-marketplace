import { bySystem } from "./acting.ts";
import type { Trx } from "./db.ts";
import { AppError } from "./errors.ts";

/** What an order removed stays away until the order is lifted. The refusal never names the order. */
export const refuseOrdered = bySystem(async (trx: Trx, subjects: string[], orders: string[] = []): Promise<void> => {
  const order = await trx
    .selectFrom("legalOrder")
    .where((eb) => eb.or([eb("subjectId", "in", subjects), ...(orders.length ? [eb("id", "in", orders)] : [])]))
    .where("action", "=", "removed")
    .where("liftedAt", "is", null)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (order) throw new AppError("WRONG_STEP");
});

/** Asks also about the records of the removal, because an offer can have moved to another property since. */
export const refuseOrderedOffer = bySystem(async (trx: Trx, offerId: string, propertyId: string): Promise<void> => {
  const removals = await trx
    .selectFrom("auditEvent")
    .where("subjectType", "=", "offer")
    .where("subjectId", "=", offerId)
    .where("action", "=", "offer.remove")
    .select("details")
    .execute();
  const orders = removals.flatMap(({ details }) => (details as { orderId?: string } | null)?.orderId ?? []);
  await refuseOrdered(trx, [offerId, propertyId], orders);
});
