import { bySystem } from "../../acting.ts";
import { type Db, sql, type Trx } from "../../db.ts";
import { today } from "../../india.ts";
import { numberKey } from "../../names.ts";
import { speaksFor } from "../../office.ts";

export interface Picture {
  id: string;
  variants: { width: number; height: number; url: string }[];
}

/** Only a photo or plan that is ready and not held back is shown to others. */
const SHOWN = sql<boolean>`media.state = 'ready' and media.hidden_until is null`;

export async function unitTypesOf(db: Db | Trx, offerId: string) {
  return db
    .selectFrom("projectUnitType as u")
    .leftJoin("media", (join) => join.onRef("media.id", "=", "u.planMediaId").on(SHOWN))
    .where("u.offerId", "=", offerId)
    .select([
      "u.id",
      "u.name",
      "u.bedrooms",
      "u.carpetSqft",
      "u.builtUpSqft",
      "u.pricePaise",
      "u.priceOn",
      "u.unitsTotal",
      "u.unitsLeft",
      "u.leftOn",
      "u.planMediaId",
      sql<Picture["variants"] | null>`media.variants`.as("plan"),
    ])
    .orderBy("u.position")
    .orderBy("u.id")
    .execute();
}

/** Newest first. `shown` leaves out photos that others may not see. */
export async function progressOf(db: Db | Trx, offerId: string, take: number, shown: boolean) {
  const entries = await db
    .selectFrom("projectProgress")
    .where("offerId", "=", offerId)
    .select(["id", "stage", "percent", "note", "happenedOn"])
    .orderBy("happenedOn", "desc")
    .orderBy("id", "desc")
    .limit(take)
    .execute();
  if (!entries.length) return [];
  const photos = await db
    .selectFrom("media")
    .where("offerId", "=", offerId)
    .where(
      "progressId",
      "in",
      entries.map((entry) => entry.id),
    )
    .$if(shown, (query) => query.where(SHOWN))
    .select(["id", "progressId", "variants"])
    .orderBy("position")
    .orderBy("id")
    .execute();
  return entries.map((entry) => ({
    ...entry,
    photos: photos
      .filter((photo) => photo.progressId === entry.id)
      .map(({ id, variants }) => ({ id, variants: (variants ?? []) as unknown as Picture["variants"] })),
  }));
}

/** Checked: the latest check of the seller, or of their office, for this number has passed and still holds. */
export const registrationsOf = bySystem(async (db: Db | Trx, offerId: string) => {
  const rows = await db
    .selectFrom("projectRegistration")
    .where("offerId", "=", offerId)
    .select(["id", "number", "covers", "endsOn", sql<boolean>`coalesce(ends_on < ${today}, false)`.as("ended")])
    .orderBy("createdAt")
    .orderBy("id")
    .execute();
  const checks = await db
    .selectFrom("offer as o")
    .innerJoin("verification as v", (join) => join.on(speaksFor))
    .where("o.id", "=", offerId)
    .where("v.kind", "=", "rera_project")
    .select([
      "v.reference",
      sql<boolean>`v.result = 'passed' and v.revoked_at is null and coalesce(v.expires_at > now(), true)`.as("holds"),
    ])
    .orderBy("v.createdAt", "desc")
    .execute();
  const latest = new Map<string, boolean>();
  for (const { reference, holds } of checks) {
    const key = numberKey(reference ?? "");
    if (!latest.has(key)) latest.set(key, holds);
  }
  return rows.map((row) => ({ ...row, checked: latest.get(numberKey(row.number)) ?? false }));
});
