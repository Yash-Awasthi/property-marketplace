import { type Db, now } from "../db.ts";
import { closeOthers, type SaleReason } from "../sales.ts";
import { BATCH } from "./shared.ts";

/** An owner who does not answer in time has agreed that the property is sold or let. */
export async function closeUnansweredSales(db: Db): Promise<void> {
  const late = await db
    .selectFrom("saleReport")
    .where("answer", "is", null)
    .where("answerBy", "<=", now)
    .select("id")
    .orderBy("answerBy")
    .limit(BATCH)
    .execute();
  for (const { id } of late) {
    await db.transaction().execute(async (trx) => {
      // The owner may have answered a moment ago.
      const report = await trx
        .selectFrom("saleReport")
        .innerJoin("offer", "offer.id", "saleReport.offerId")
        .where("saleReport.id", "=", id)
        .where("saleReport.answer", "is", null)
        .select(["offer.id", "offer.propertyId", "offer.intent", "saleReport.reason"])
        .forUpdate("saleReport")
        .executeTakeFirst();
      if (!report) return;
      await trx.updateTable("saleReport").set({ answer: "yes", answeredAt: now }).where("id", "=", id).execute();
      await closeOthers(trx, report, report.reason as SaleReason);
    });
  }
}
