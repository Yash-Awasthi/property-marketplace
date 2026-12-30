/** The only seller of a property that was never public may still correct where it is and how large. */

import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { asSystem, bySystem } from "../../acting.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { degreesFor, metresBetween, polygonText } from "../../geo.ts";
import type { Person } from "../../http.ts";
import {
  type Candidate,
  columnsOf,
  compareKeys,
  findPlace,
  identityKeys,
  type PropertyInput,
  propertyFacts,
  propertyInput,
  refuseWrongPlace,
  sqft,
  tellCandidates,
} from "../../matching.ts";
import { evaluateOffer, loadOffer, refuseUnlawful } from "../../publishing.ts";
import { LAND, settings } from "../../settings.ts";
import { checkVersion, fullOffer, OPEN, ownOffer } from "./shared.ts";

/** The values are checked as those of a new listing, once they stand beside the other facts. */
export const propertyChange = z.strictObject({
  typedAddress: z.string().optional(),
  pinCode: z.string().optional(),
  district: z.string().optional(),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  locationFrom: z.enum(["map", "device"]).optional(),
  area: z.unknown().optional(),
  bedrooms: z.unknown().optional(),
  /** Null takes the boundary away. */
  boundary: z.unknown().optional(),
  /** The seller has seen the possible matches and says this is another place. */
  different: z.boolean().default(false),
});

const load = (trx: Trx, id: string) =>
  trx.selectFrom("property").where("id", "=", id).selectAll().forUpdate().executeTakeFirstOrThrow();
type Property = Awaited<ReturnType<typeof load>>;

/** The facts of the property as a request for a new listing would give them. */
function asInput(row: Property): Record<string, unknown> {
  const details = row.details as Record<string, unknown> & { area?: unknown; identity?: object };
  const boundary = row.boundaryGeojson as { coordinates: number[][][] } | null;
  return {
    type: row.type,
    localityId: row.localityId,
    typedAddress: row.typedAddress,
    pinCode: row.pinCode,
    latitude: row.latitude,
    longitude: row.longitude,
    // A seller cannot say that staff saw the place. The stored word stays while the pin does.
    locationFrom: row.locationFrom === "site_visit" ? "map" : row.locationFrom,
    area: details.area ?? { value: Number(row.areaSqft), unit: "sqft" },
    ...(row.bedrooms !== null && { bedrooms: row.bedrooms }),
    ...(row.projectName && { projectName: row.projectName }),
    ...(row.areaName && { areaName: row.areaName }),
    ...(boundary && { boundary: boundary.coordinates[0]!.slice(0, -1) }),
    details: Object.fromEntries(Object.entries(details).filter(([key]) => key in propertyFacts.shape)),
    identity: details.identity ?? {},
  };
}

/** Other properties that the new pin, area or boundary comes close to. */
const neighbours = bySystem(lookAround);
async function lookAround(trx: Trx, id: string, input: PropertyInput, officialCode: string, stateCode: string) {
  const mine = identityKeys(input, { officialCode, stateCode });
  const land = LAND.has(input.type);
  const most = settings.matchMetres[land ? "land" : "building"];
  const reach = degreesFor(most, input.latitude);
  const outline = input.boundary ? polygonText(input.boundary, 0.03) : null;
  const rows = await trx
    .selectFrom("property")
    .where("id", "!=", id)
    .where("status", "!=", "merged")
    .where("type", "in", land ? ["plot", "farmland"] : [input.type])
    // A pair that was asked about before is not asked again.
    .where(
      sql<boolean>`not exists (select 1 from match_decision m
        where (m.property_id = ${id} and m.candidate_id = property.id) or (m.candidate_id = ${id} and m.property_id = property.id))`,
    )
    .where(
      sql<boolean>`(point(longitude, latitude) <@ box(point(${input.longitude - reach}, ${input.latitude - reach}), point(${input.longitude + reach}, ${input.latitude + reach}))
        or boundary && ${outline}::polygon)`,
    )
    .select([
      "id",
      "typedAddress",
      "areaSqft",
      "latitude",
      "longitude",
      sql<boolean>`coalesce(boundary && ${outline}::polygon, false)`.as("overlaps"),
      sql<boolean>`exists (select 1 from offer o where o.property_id = property.id and o.status = 'live')`.as("public"),
      sql<string[]>`array(select i.key from property_identity i where i.property_id = property.id)`.as("keys"),
    ])
    .limit(300)
    .execute();

  const area = sqft(input.area);
  const found: Candidate[] = [];
  for (const { keys, ...row } of rows) {
    const metres = Math.round(metresBetween([input.longitude, input.latitude], [row.longitude, row.latitude]));
    const difference = Math.abs(row.areaSqft - area) / Math.max(row.areaSqft, area);
    const different = keys.some((key) => mine.some((own) => compareKeys(own.key, key) === "different"));
    if (!row.overlaps && (different || metres > most || difference > settings.matchArea)) continue;
    const near = 0.5 * (1 - metres / most) + 0.5 * (1 - difference / settings.matchArea);
    const score = row.overlaps ? 1 : Math.round(Math.min(1, Math.max(0, near)) * 1000) / 1000;
    found.push({ ...row, metres, unknown: false, score });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, 5);
}

/** Only while this person is the one seller and no page of it was ever public. */
const refuseShared = bySystem(stopIfShared);
async function stopIfShared(trx: Trx, property: Property, personId: string) {
  const other = await trx
    .selectFrom("offer")
    .where("propertyId", "=", property.id)
    .where((eb) => eb.or([eb("sellerId", "!=", personId), eb("publishedAt", "is not", null)]))
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (other || property.status !== "open") throw new AppError("WRONG_STEP");
}

export async function changeProperty(
  trx: Trx,
  /** Given where the caller says which version it has seen. */
  request: FastifyRequest | null,
  person: Person,
  offerId: string,
  { different, ...change }: z.infer<typeof propertyChange>,
) {
  const offer = await ownOffer(trx, person, offerId);
  if (request) checkVersion(request, offer.version);
  if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
  const property = await load(trx, offer.propertyId);
  await refuseShared(trx, property, offer.sellerId);

  const merged: Record<string, unknown> = { ...asInput(property), ...change };
  if (merged.boundary === null) delete merged.boundary;
  const input = propertyInput.parse(merged);
  const place = await findPlace(trx, input.localityId);
  await refuseWrongPlace(trx, place, input);
  const possible = await neighbours(trx, property.id, input, place.officialCode, place.stateCode);
  if (possible.length && !different) {
    throw new AppError("POSSIBLE_MATCH", { extra: await tellCandidates(trx, possible) });
  }

  const samePin = input.latitude === property.latitude && input.longitude === property.longitude;
  const seen = samePin && property.locationFrom === "site_visit" && { locationFrom: "site_visit" };
  const columns = { ...columnsOf(input, offer.sellerId), ...seen };
  const details = { ...(property.details as object), ...JSON.parse(columns.details) };
  await trx
    .updateTable("property")
    .set({ ...columns, details: JSON.stringify(details), updatedAt: now })
    .where("id", "=", property.id)
    .execute();
  // Or the old facts would come back when the right of the seller is proved. A colleague may make the edit, or the
  // seller who took the listing over, so it is the offer that names the facts.
  await asSystem(() =>
    trx
      .updateTable("propertySubmission")
      .set({ facts: JSON.stringify({ ...input, ...seen }) })
      .where("propertyId", "=", property.id)
      .where("offerId", "in", (eb) => eb.selectFrom("offer").where("propertyId", "=", property.id).select("offer.id"))
      .execute(),
  );

  const moved =
    !samePin ||
    sqft(input.area) !== Number(property.areaSqft) ||
    JSON.stringify(input.boundary ?? null) !== JSON.stringify(asInput(property).boundary ?? null);
  const own = trx.selectFrom("offer").where("propertyId", "=", property.id).select("offer.id");
  if (moved) {
    // What was seen on the ground was seen at the old place.
    for (const table of ["liveVideoCheck", "siteVisit"] as const) {
      await asSystem(() =>
        trx
          .updateTable(table)
          .set({ cancelledAt: now, cancelledBy: person.id, expiresAt: sql<Date>`least(expires_at, now())` })
          .where("offerId", "in", own)
          .where("result", "=", "passed")
          .where("cancelledAt", "is", null)
          .execute(),
      );
    }
  }
  if (possible.length) {
    await asSystem(() =>
      trx
        .insertInto("matchDecision")
        .values(
          possible.map((candidate) => ({
            propertyId: property.id,
            candidateId: candidate.id,
            score: candidate.score,
            signals: JSON.stringify({ metres: candidate.metres, overlaps: candidate.overlaps, unknown: false }),
            outcome: "waiting",
          })),
        )
        .execute(),
    );
    await asSystem(() =>
      trx.deleteFrom("offerCheck").where("offerId", "in", own).where("kind", "=", "duplicate").execute(),
    );
  }

  const open = await trx
    .updateTable("offer")
    .set((eb) => ({ updatedAt: now, version: eb("version", "+", 1) }))
    .where("propertyId", "=", property.id)
    .where("status", "in", [...OPEN])
    .returning(["id", "status"])
    .execute();
  for (const other of open) {
    if (other.status === "draft") continue;
    await refuseUnlawful(trx, (await loadOffer(trx, other.id))!);
    await evaluateOffer(trx, other.id);
  }
  return fullOffer(trx, person, offerId);
}
