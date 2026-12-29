import { type Db, now, sql } from "../db.ts";
import { publicChanged } from "../public-change.ts";
import { lockSale } from "../sales.ts";
import { settings } from "../settings.ts";
import { askAbout } from "./availability.ts";
import { BATCH } from "./shared.ts";

/** Silence closes nothing: every other seller is asked whether the property is still available. */
export async function endUnansweredSales(db: Db): Promise<void> {
  const late = await db
    .selectFrom("saleReport")
    .innerJoin("offer", "offer.id", "saleReport.offerId")
    .where("saleReport.answer", "is", null)
    .where("saleReport.answerBy", "<=", now)
    .select(["saleReport.id", "offer.propertyId", "offer.intent"])
    .orderBy("saleReport.answerBy")
    .limit(BATCH)
    .execute();
  for (const { id, ...sale } of late) {
    await db.transaction().execute(async (trx) => {
      await lockSale(trx, sale);
      // The owner may have answered a moment ago.
      const ended = await trx
        .updateTable("saleReport")
        .set({ answer: "none", answeredAt: now })
        .where("id", "=", id)
        .where("answer", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (!ended) return;
      await askAbout(trx, sale.propertyId, sale.intent);
      await publicChanged(trx, [sale.propertyId]);
    });
  }
}

/** Sellers whose word about a sale was denied by the owner several times. A reviewer looks at them. */
export async function findFalseSales(db: Db): Promise<void> {
  await sql`
    insert into fraud_signal (kind, account_id, details, fingerprint)
    select 'false_sales', reported_by, jsonb_build_object('denied', n), 'false_sales|' || reported_by || '|' || n
    from (select reported_by, count(*) / ${settings.falseSales}::int * ${settings.falseSales}::int as n
      from sale_report where answer = 'no' and not by_owner
      group by reported_by having count(*) >= ${settings.falseSales}) found
    order by reported_by limit ${BATCH} on conflict (fingerprint) do nothing`.execute(db);
}
