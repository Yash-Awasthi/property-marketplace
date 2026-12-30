/**
 * Sums of registered sales from a licensed or official source. Only sums are taken, never a single sale, and no
 * two that are shown at one time can be subtracted into fewer sales than the least.
 */
import { z } from "zod";
import type { Db, Trx } from "./db.ts";
import { env } from "./env.ts";
import { enqueue } from "./jobs.ts";
import { PROPERTY_TYPES } from "./matching.ts";
import { switches } from "./settings.ts";
import { supplierSlot } from "./supplier.ts";

export const LEAST_SALES = 10;
/** Marks a period that gives no figure until a correction brings enough sales. No real price is one paisa. */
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
        type: z.enum(PROPERTY_TYPES.filter((type) => type !== "project" && type !== "pg")),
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

  if (sourceDate < old.sourceDate) return false;
  const next =
    sales < LEAST_SALES
      ? { sales: Math.max(1, sales), medianPaisePerSqft: WITHHELD }
      : { sales, medianPaisePerSqft: median };
  if (next.sales === old.sales && next.medianPaisePerSqft === old.medianPaisePerSqft) {
    if (sourceDate === old.sourceDate) return false;
    await trx
      .updateTable("registeredPrice")
      .set({ sourceDate })
      .where((eb) => eb.and(key))
      .execute();
    return true;
  }
  await trx
    .updateTable("registeredPrice")
    .set({ ...next, sourceDate, correctedAt: new Date() })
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

const PAGE = 100;

const shown = (db: Db) =>
  db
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
    ]);

/** For the page of one locality: all its periods. */
export const registeredPrices = (db: Db, { localityId }: { localityId: string }) =>
  shown(db).where("localityId", "=", localityId).orderBy("periodTo", "desc").orderBy("type").limit(PAGE).execute();

interface District {
  stateCode: string;
  district: string;
}

/** The newest period of each locality for one type, by name and in pages. */
export async function registeredByPlace(db: Db, type: Sum["type"], page: number, district?: District) {
  const newest = shown(db)
    .where("type", "=", type)
    .$if(district !== undefined, (all) =>
      all.where("locality.stateCode", "=", district!.stateCode).where("locality.district", "=", district!.district),
    )
    .distinctOn("localityId")
    .orderBy("localityId")
    .orderBy("periodTo", "desc");
  const rows = await db
    .selectFrom(newest.as("newest"))
    .selectAll()
    .orderBy("nameEn")
    .orderBy("localityId")
    .limit(PAGE + 1)
    .offset((page - 1) * PAGE)
    .execute();
  return { items: rows.slice(0, PAGE), more: rows.length > PAGE };
}
