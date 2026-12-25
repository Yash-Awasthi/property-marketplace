import { bySystem } from "./acting.ts";
import { type Db, now, sql, type Trx } from "./db.ts";
import { metresBetween } from "./geo.ts";
import { columnsOf, findPlace, identityKeys, type PropertyInput } from "./matching.ts";
import type { loadOffer } from "./publishing.ts";
import { LAND, settings } from "./settings.ts";

type Offer = NonNullable<Awaited<ReturnType<typeof loadOffer>>>;

/** Keeps what this seller said about the place, beside what others said. */
export const keepFacts = (trx: Trx, propertyId: string, offerId: string, accountId: string, input: PropertyInput) =>
  trx
    .insertInto("propertySubmission")
    .values({ propertyId, offerId, accountId, facts: JSON.stringify(input) })
    .execute();

/** What the seller of this offer said, or nothing if they joined a page that was already public. */
export async function ownFacts(db: Db, offerId: string): Promise<PropertyInput | null> {
  const row = await db
    .selectFrom("propertySubmission")
    .where("offerId", "=", offerId)
    .select("facts")
    .orderBy("createdAt")
    .limit(1)
    .executeTakeFirst();
  return (row?.facts as unknown as PropertyInput | undefined) ?? null;
}

/** Row rules show the facts of all sellers to staff and the worker only. Others cannot tell who was first. */
async function seesAll(trx: Trx): Promise<boolean> {
  const { rows } = await sql<{ all: boolean }>`
    select current_user = 'marketplace_worker' or exists (
      select 1 from account_role
      where account_id = nullif(current_setting('app.account_id', true), '')::uuid and role in ('reviewer', 'admin')
    ) as "all"`.execute(trx);
  return rows[0]!.all;
}

/** The facts of a second proven seller that do not fit the public ones. */
function differences(offer: Offer, input: PropertyInput) {
  const { areaSqft, pinCode, latitude, longitude, bedrooms } = columnsOf(input, "");
  const metres = metresBetween([offer.longitude, offer.latitude], [longitude, latitude]);
  const area = Math.abs(areaSqft - offer.areaSqft) / Math.max(areaSqft, offer.areaSqft);
  // So far away that it may be another place. Then the pin of the first owner must not move.
  const apart = metres > settings.sameMetres;
  return {
    ...(apart && { apart: { offerId: offer.id, metres: Math.round(metres) } }),
    ...(!apart &&
      metres > settings.matchMetres[LAND.has(offer.type) ? "land" : "building"] / 2 && { latitude, longitude }),
    ...(area > settings.matchArea && { areaSqft }),
    ...(pinCode !== offer.pinCode && { pinCode }),
    ...(bedrooms !== null && offer.bedrooms !== null && bedrooms !== offer.bedrooms && { bedrooms }),
  };
}

/**
 * Call it when the right of this seller has been proved. The first one's facts become the
 * public facts. Later ones are compared, and what differs goes to a reviewer. True if the property changed.
 */
export const settleFacts = bySystem(settle);
async function settle(trx: Trx, offer: Offer): Promise<boolean> {
  if (!(await seesAll(trx))) return false;
  const mine = await trx
    .selectFrom("propertySubmission")
    .where("offerId", "=", offer.id)
    .where("usedAt", "is", null)
    .where(sql<boolean>`not facts ? 'compared'`)
    .select(["id", "facts"])
    .orderBy("createdAt")
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
  if (!mine) return false;
  const input = mine.facts as unknown as PropertyInput;
  const { rows } = await sql<{ settled: boolean }>`
    select exists (select 1 from property_submission where property_id = ${offer.propertyId} and used_at is not null)
      or exists (select 1 from offer where property_id = ${offer.propertyId} and id <> ${offer.id} and status = 'live') as settled`.execute(
    trx,
  );

  if (rows[0]!.settled) {
    const proposed = differences(offer, input);
    await trx
      .updateTable("propertySubmission")
      .set({ facts: sql`facts || '{"compared": true}'` })
      .where("id", "=", mine.id)
      .execute();
    if (Object.keys(proposed).length) {
      await trx
        .insertInto("propertyCorrection")
        .values({
          propertyId: offer.propertyId,
          requestedBy: offer.sellerId,
          proposed: JSON.stringify(proposed),
          reason:
            "apart" in proposed
              ? "Perhaps two properties: another seller with proof put the pin far from this one."
              : "Another seller with proof gave these facts for the same property.",
        })
        .execute();
    }
    return false;
  }

  await trx.updateTable("propertySubmission").set({ usedAt: now }).where("id", "=", mine.id).execute();
  const columns = columnsOf(input, offer.sellerId);
  const { rows: changed } = await sql`
    select 1 from property where id = ${offer.propertyId} and (latitude, longitude, typed_address, area_sqft, pin_code, details)
      is distinct from (${columns.latitude}::float8, ${columns.longitude}::float8, ${columns.typedAddress}, ${columns.areaSqft}::numeric, ${columns.pinCode}, ${columns.details}::jsonb)`.execute(
    trx,
  );
  if (!changed.length) return false;
  await trx
    .updateTable("property")
    .set({ ...columns, updatedAt: now })
    .where("id", "=", offer.propertyId)
    .execute();
  const keys = identityKeys(input, await findPlace(trx, offer.localityId));
  if (keys.length) {
    await trx
      .insertInto("propertyIdentity")
      .values(keys.map((key) => ({ ...key, propertyId: offer.propertyId })))
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
  return true;
}
