/** What a sale or a letting does to the other offers, and the question to the owner who agreed. */
import { bySystem } from "./acting.ts";
import { lock, now, sql, type Trx } from "./db.ts";
import type { OfferIntent } from "./db-types.ts";
import { notify } from "./notify.ts";
import { setStatus } from "./publishing.ts";
import { settings } from "./settings.ts";

export type SaleReason = "sold" | "let";
interface Sold {
  id: string;
  propertyId: string;
  intent: OfferIntent;
}

/**
 * Whoever ends a sale waits here before locking any row. Otherwise one holds an offer and wants the question about it,
 * while another holds the question and wants the offer.
 */
export const lockSale = (trx: Trx, { propertyId, intent }: Omit<Sold, "id">) =>
  lock(trx, `sale|${propertyId}|${intent}`);

/** The owner whose yes this offer stands on, if there is one. */
export async function consentingOwner(trx: Trx, offerId: string): Promise<string | null> {
  const row = await trx
    .selectFrom("authority")
    .where("offerId", "=", offerId)
    .where("kind", "=", "owner_consent")
    .where("result", "=", "passed")
    .where("revokedAt", "is", null)
    .where("grantedBy", "is not", null)
    .orderBy("createdAt", "desc")
    .select("grantedBy")
    .limit(1)
    .executeTakeFirst();
  return row?.grantedBy ?? null;
}

export async function askOwner(trx: Trx, offerId: string, reportedBy: string, ownerId: string, reason: SaleReason) {
  const report = await trx
    .insertInto("saleReport")
    .values({
      offerId,
      reportedBy,
      ownerId,
      reason,
      answerBy: sql<Date>`now() + make_interval(days => ${settings.saleAnswerDays})`,
    })
    // One question at a time. A second report of the same offer waits for the first answer.
    .onConflict((conflict) => conflict.column("offerId").where("answer", "is", null).doNothing())
    .returning("id")
    .executeTakeFirst();
  if (!report) return;
  await notify(trx, ownerId, "offers", "confirm_sold", `sale:${report.id}`, {
    saleReportId: report.id,
    offerId,
    reason,
  });
}

/**
 * Closes every other public or waiting offer of the same kind and tells sellers and savers. While the property is
 * frozen a reviewer decides whose it is, so the word of one side ends nothing of the others.
 */
export const closeOthers = bySystem(closeOffers);
async function closeOffers(trx: Trx, sold: Sold, reason: SaleReason, answeredBy?: string): Promise<string[]> {
  const property = await trx
    .selectFrom("property")
    .where("id", "=", sold.propertyId)
    .select("status")
    .executeTakeFirstOrThrow();
  if (property.status === "frozen") return [];
  const others = await trx
    .selectFrom("offer")
    .where("propertyId", "=", sold.propertyId)
    .where("intent", "=", sold.intent)
    .where("status", "in", ["checking", "live", "paused"])
    .select(["id", "sellerId"])
    .orderBy("id")
    .forUpdate()
    .execute();
  for (const other of others) {
    await setStatus(trx, other.id, "closed", reason);
    if (other.sellerId === answeredBy) continue;
    await notify(trx, other.sellerId, "offers", "owner_closed", `closed:${other.id}`, { offerId: other.id, reason });
  }
  // Questions about this property that are still open are settled with it.
  await trx
    .updateTable("saleReport")
    .set({ answer: "yes", answeredAt: now })
    .where("answer", "is", null)
    .where("offerId", "in", (eb) =>
      eb
        .selectFrom("offer")
        .where("propertyId", "=", sold.propertyId)
        .where("intent", "=", sold.intent)
        .select("offer.id"),
    )
    .execute();
  const savers = await trx
    .selectFrom("savedProperty")
    .where("propertyId", "=", sold.propertyId)
    .select("accountId")
    .execute();
  for (const { accountId } of savers) {
    await notify(trx, accountId, "alerts", "saved_closed", `closed:${sold.propertyId}:${sold.id}`, {
      propertyId: sold.propertyId,
      reason,
    });
  }
  return others.map((other) => other.id);
}
