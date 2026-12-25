import type { Db } from "./db.ts";

const KEEP = 60 * 60_000;
let kept: { until: number; names: Promise<Map<string, string>> } | undefined;

async function read(db: Db) {
  const rows = await db
    .selectFrom("locality")
    .where("kind", "=", "district")
    .where("nameHi", "is not", null)
    .select(["stateCode", "district", "nameHi"])
    .execute();
  return new Map(rows.map((row) => [`${row.stateCode}|${row.district}`, row.nameHi!.replace(/ (ज़िला|जिला)$/, "")]));
}

/** The Hindi name of a district, for places that carry only its English one. */
export async function districtHi(db: Db, stateCode: string, district: string): Promise<string | null> {
  if (!kept || kept.until < Date.now()) {
    const names = read(db);
    kept = { until: Date.now() + KEEP, names };
    names.catch(() => {
      kept = undefined;
    });
  }
  return (await kept.names).get(`${stateCode}|${district}`) ?? null;
}
