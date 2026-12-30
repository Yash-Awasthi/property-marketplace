/** What a sale or a letting does to the other offers, and the questions to the owners. */
import { asSystem, bySystem } from "./acting.ts";
import { lock, now, sql, type Trx } from "./db.ts";
import type { OfferIntent } from "./db-types.ts";
import { notify } from "./notify.ts";
import { evaluateOffer, ownersOf, setStatus } from "./publishing.ts";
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

export async function askOwner(
  trx: Trx,
  offerId: string,
  reportedBy: string,
  ownerId: string,
  reason: SaleReason,
  byOwner = false,
) {
  const report = await trx
    .insertInto("saleReport")
    .values({
      offerId,
      reportedBy,
      ownerId,
      reason,
      byOwner,
      answerBy: sql<Date>`now() + make_interval(days => ${settings.saleAnswerDays})`,
    })
    // One question at a time. A second report of the same offer waits for the first answer.
    .onConflict((conflict) => conflict.columns(["offerId", "ownerId"]).where("answer", "is", null).doNothing())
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
 * A proven owner says that it is sold or let. A sale needs the word of everybody who owns it: the others are asked,
 * and the offers close with the last yes.
 */
export async function ownerSays(trx: Trx, sold: Sold, reason: SaleReason, ownerId: string) {
  if (reason === "sold" && (await askCoOwners(trx, sold, ownerId))) return { closed: [], ownersMustConfirm: true };
  return { closed: await closeOthers(trx, sold, reason, ownerId) };
}

const askCoOwners = bySystem(async (trx: Trx, sold: Sold, ownerId: string): Promise<boolean> => {
  const property = await trx
    .selectFrom("property")
    .where("id", "=", sold.propertyId)
    .select("status")
    .executeTakeFirstOrThrow();
  // Rivals in a dispute are not asked about each other's sale.
  if (property.status === "frozen") return false;
  const asked = await trx
    .selectFrom("saleReport")
    .where("offerId", "=", sold.id)
    // An answer to an earlier sale that fell through says nothing about this one.
    .where("createdAt", ">", (eb) =>
      eb
        .selectFrom("offerEvent")
        .where("offerId", "=", sold.id)
        .where("toStatus", "=", "draft")
        .select(sql<Date>`coalesce(max(recorded_at), '-infinity')`.as("at")),
    )
    .select(["ownerId", "reportedBy", "byOwner", "answer"])
    .execute();
  const agreed = new Set([ownerId]);
  for (const row of asked) {
    if (row.byOwner) agreed.add(row.reportedBy);
    if (row.answer === "yes") agreed.add(row.ownerId);
  }
  const others = (await ownersOf(trx, sold.propertyId)).filter((owner) => !agreed.has(owner));
  for (const owner of others) {
    if (!asked.some((row) => row.ownerId === owner)) await askOwner(trx, sold.id, ownerId, owner, "sold", true);
  }
  return others.length > 0;
});

/** An owner said that it is sold, and another owner has not answered yet: nobody new makes contact. */
export const saleWaits = bySystem(async (trx: Trx, propertyId: string): Promise<boolean> => {
  const row = await trx
    .selectFrom("saleReport")
    .innerJoin("offer", "offer.id", "saleReport.offerId")
    .where("offer.propertyId", "=", propertyId)
    .where("saleReport.byOwner", "=", true)
    .where("saleReport.answer", "is", null)
    .select("saleReport.id")
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
});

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
  if (reason === "sold") await endRights(trx, sold.propertyId);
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

/** The old owner proves nothing any more, and neither does a yes or a power that came from them. */
async function endRights(trx: Trx, propertyId: string) {
  await trx
    .updateTable("authority")
    .set({ result: "expired", note: "property_sold", soldAt: now })
    .where("offerId", "in", (eb) => eb.selectFrom("offer").where("propertyId", "=", propertyId).select("offer.id"))
    .where("kind", "in", ["title", "owner_consent", "signed_consent", "power_of_attorney"])
    .where("result", "=", "passed")
    .where("revokedAt", "is", null)
    .execute();
  const left = await trx
    .selectFrom("offer")
    .where("propertyId", "=", propertyId)
    .where("status", "in", ["checking", "live"])
    .select("id")
    .orderBy("id")
    .execute();
  for (const { id } of left) await evaluateOffer(trx, id);
}

/** The sale fell through: the seller's own papers wait for a reviewer, who decides whether they count again. */
export async function askAgain(trx: Trx, offerId: string) {
  await asSystem(() =>
    trx
      .updateTable("authority")
      .set({ result: "pending", note: "sale_undone", soldAt: null, checkedAt: null, checkedBy: null })
      .where("offerId", "=", offerId)
      .where("kind", "in", ["title", "signed_consent", "power_of_attorney"])
      .where("grantedBy", "is", null)
      .where("revokedAt", "is", null)
      .where("soldAt", ">", sql<Date>`now() - make_interval(days => ${settings.saleUndoDays})`)
      .execute(),
  );
}
