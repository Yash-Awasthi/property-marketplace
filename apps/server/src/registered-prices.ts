/**
 * Sums of registered sales from a licensed or official source. Only sums are taken, never a single sale, and no
 * two that are shown can be subtracted into fewer sales than the least.
 */
import { z } from "zod";
import type { Db, Trx } from "./db.ts";
import { env } from "./env.ts";
import { enqueue } from "./jobs.ts";
import { PROPERTY_TYPES } from "./matching.ts";
import { switches } from "./settings.ts";
import { supplierSlot } from "./supplier.ts";

export const LEAST_SALES = 10;
/** Marks a period that gives no figure from now on. No real price is one paisa. */
const WITHHELD = 1;

export interface PriceSource {
  name: string;
  sums(signal: AbortSignal): Promise<unknown>;
}

export const sumsShape = z.object({
  rows: z
    .array(
      z.object({
        source: z.string().trim().min(3).max(100),
        sourceDate: z.iso.date(),
        officialCode: z.string().min(1).max(60),
        type: z.enum(PROPERTY_TYPES.filter((type) => type !== "project")),
        periodFrom: z.iso.date(),
        periodTo: z.iso.date(),
        sales: z.int().min(0).max(1e7),
        medianPaisePerSqft: z.int().min(2).max(1e12),
      }),
    )
    .max(20_000),
});
type Sum = z.infer<typeof sumsShape>["rows"][number];

export const priceSource = supplierSlot<PriceSource>({
  label: "registered price source",
  variable: "REGISTERED_PRICE_SOURCE",
  on: () => switches.registeredPrices,
  standIn: () => ({ name: "stand-in", sums: async () => ({ rows: [] }) }),
});

/** True when something that pages show has changed. */
async function take(trx: Trx, localityId: string, row: Sum): Promise<boolean> {
  const { sales, sourceDate, medianPaisePerSqft: median } = row;
  const key = {
    localityId,
    type: row.type,
    periodFrom: row.periodFrom,
    periodTo: row.periodTo,
    source: row.source,
  };
  const old = await trx
    .selectFrom("registeredPrice")
    .where((eb) => eb.and(key))
    .select(["sales", "medianPaisePerSqft", "sourceDate"])
    .executeTakeFirst();

  if (!old) {
    if (sales < LEAST_SALES || row.periodTo < row.periodFrom) return false;
    // A period that overlaps another, of any source, would give the sales between them by subtraction.
    const overlapping = await trx
      .selectFrom("registeredPrice")
      .where("localityId", "=", localityId)
      .where("type", "=", row.type)
      .where("periodFrom", "<=", row.periodTo)
      .where("periodTo", ">=", row.periodFrom)
      .select("sales")
      .limit(1)
      .executeTakeFirst();
    if (overlapping) return false;
    await trx
      .insertInto("registeredPrice")
      .values({ ...key, sales, sourceDate, medianPaisePerSqft: median })
      .execute();
    return true;
  }

  const older = sourceDate < old.sourceDate;
  if (older || old.medianPaisePerSqft === WITHHELD) return false;
  if (sales === old.sales && median === old.medianPaisePerSqft) {
    if (sourceDate === old.sourceDate) return false;
    await trx
      .updateTable("registeredPrice")
      .set({ sourceDate })
      .where((eb) => eb.and(key))
      .execute();
    return true;
  }
  // The old and the new figure together would tell of the few sales between them.
  const few = sales < LEAST_SALES || (sales !== old.sales && Math.abs(sales - old.sales) < LEAST_SALES);
  await trx
    .updateTable("registeredPrice")
    .set({
      sales: Math.max(1, sales),
      medianPaisePerSqft: few ? WITHHELD : median,
      sourceDate,
      correctedAt: new Date(),
    })
    .where((eb) => eb.and(key))
    .execute();
  return true;
}

export async function takeRegisteredPrices(db: Db): Promise<void> {
  const from = priceSource.get();
  if (!from) return;
  const answer = await priceSource.ask(sumsShape, (signal) => from.sums(signal));
  if (!answer) return;
  await db.transaction().execute(async (trx) => {
    // Only the smallest places: a sum for a city less the sums of its parts would be a sum of few.
    const places = await trx
      .selectFrom("locality")
      .where("kind", "=", "locality")
      .where("officialCode", "in", [...new Set(answer.rows.map((row) => row.officialCode)), ""])
      .select(["id", "officialCode"])
      .execute();
    const ids = new Map(places.map((place) => [place.officialCode, place.id]));
    const changed = new Set<string>();
    for (const row of answer.rows) {
      const id = ids.get(row.officialCode);
      if (id && (await take(trx, id, row))) changed.add(id);
    }
    if (changed.size && env.WEB_ADDRESS.length && env.REFRESH_SECRET && switches.publicPages) {
      await enqueue(trx, "pages.refresh", { names: ["lists", ...[...changed].map((id) => `place:${id}`)] });
    }
  });
}

/** For public pages: one locality with all its periods, or one type with the newest period of each locality. */
export async function registeredPrices(db: Db, of: { localityId: string } | { type: Sum["type"] }) {
  const rows = await db
    .selectFrom("registeredPrice")
    .innerJoin("locality", "locality.id", "registeredPrice.localityId")
    .where("sales", ">=", LEAST_SALES)
    .where("medianPaisePerSqft", ">", WITHHELD)
    .select([
      "localityId",
      "nameEn",
      "nameHi",
      "type",
      "periodFrom",
      "periodTo",
      "source",
      "sourceDate",
      "sales",
      "medianPaisePerSqft",
      "correctedAt",
    ])
    .$if("localityId" in of, (query) => query.where("localityId", "=", (of as { localityId: string }).localityId))
    .$if("type" in of, (query) => query.where("type", "=", (of as { type: Sum["type"] }).type).distinctOn("localityId"))
    .$if("type" in of, (query) => query.orderBy("localityId"))
    .orderBy("periodTo", "desc")
    .orderBy("type")
    .limit(100)
    .execute();
  return "type" in of ? rows.sort((a, b) => a.nameEn.localeCompare(b.nameEn)) : rows;
}
