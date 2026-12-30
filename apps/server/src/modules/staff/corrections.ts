import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { type Point, polygonText } from "../../geo.ts";
import { change, idParam, staff } from "../../http.ts";
import {
  findMatches,
  findPlace,
  identityKeys,
  type Place,
  type PropertyInput,
  propertyFacts,
  propertyInput,
  refuseWrongPlace,
  sqft,
} from "../../matching.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer, loadOffer, refuseUnlawful } from "../../publishing.ts";
import { publicTextProblems } from "../../words.ts";
import { refuseOwnCase, verdict } from "./shared.ts";

interface Proposed {
  typedAddress?: string;
  pinCode?: string;
  latitude?: number;
  longitude?: number;
  areaSqft?: number;
  bedrooms?: number;
  boundary?: Point[];
  details?: PropertyInput["details"];
  /** Not a change: the offer whose pin is so far that it may be another property. */
  apart?: { offerId: string; metres: number };
}

const loadProperty = (trx: Trx, id: string) =>
  trx.selectFrom("property").where("id", "=", id).selectAll().forUpdate().executeTakeFirstOrThrow();
type Property = Awaited<ReturnType<typeof loadProperty>>;

/** The property as a seller would enter it on a new listing. */
function factsOf(property: Property): PropertyInput {
  const stored = property.details as { area?: PropertyInput["area"]; identity?: PropertyInput["identity"] };
  const ring = (property.boundaryGeojson as { coordinates: Point[][] } | null)?.coordinates[0];
  const facts = Object.entries(property.details as object).filter(([key]) => key in propertyFacts.shape);
  return {
    type: property.type,
    localityId: property.localityId,
    typedAddress: property.typedAddress,
    pinCode: property.pinCode,
    latitude: property.latitude,
    longitude: property.longitude,
    locationFrom: "map",
    area: stored.area ?? { value: Number(property.areaSqft), unit: "sqft" },
    ...(property.bedrooms !== null && { bedrooms: property.bedrooms }),
    ...(property.projectName && { projectName: property.projectName }),
    ...(property.areaName && { areaName: property.areaName }),
    ...(ring && { boundary: ring.slice(0, -1) }),
    details: Object.fromEntries(facts),
    identity: {
      ...(property.privateUnit && { unit: property.privateUnit }),
      ...stored.identity,
    },
  };
}

/** A correction cannot change who the property is, so a fault there does not stand in its way. */
function checked(input: PropertyInput): { complete: boolean } {
  const found = propertyInput.safeParse(input).error?.issues ?? [];
  const issues = found.filter((issue) => !["identity", "projectName"].includes(String(issue.path[0])));
  if (issues.length) throw new z.ZodError(issues);
  return { complete: !found.length };
}

function refuseWords(typedAddress: string) {
  const [problem] = publicTextProblems({ typedAddress }).typedAddress;
  if (!problem) return;
  throw new AppError("BAD_REQUEST", {
    fields: { typedAddress: "Change the address" },
    problems: { typedAddress: { code: problem } },
  });
}

/**
 * Builds the keys again and looks for the same place elsewhere, as for a new listing.
 * A key that no longer fits is renamed, so that it matches nothing.
 */
async function rekey(
  trx: Trx,
  correctionId: string,
  propertyId: string,
  old: string[],
  input: PropertyInput,
  at: Place,
) {
  const keys = identityKeys(input, at);
  const retired = (key: string) => `retired|${correctionId}|${key}`;
  const rename = (from: string, to: string) =>
    trx
      .updateTable("propertyIdentity")
      .set({ key: to })
      .where("key", "=", from)
      .where("propertyId", "=", propertyId)
      .returning("key")
      .executeTakeFirst();
  // Its own keys are set aside, or the search would find only the property itself.
  for (const key of old) await rename(key, retired(key));

  const found = await findMatches(trx, input, at);
  // Homes with one number that a reviewer has told apart stay apart.
  const apart = await trx
    .selectFrom("matchDecision")
    .where("outcome", "=", "different")
    .where((eb) => eb.or([eb("propertyId", "=", propertyId), eb("candidateId", "=", propertyId)]))
    .select(["propertyId", "candidateId"])
    .execute();
  const known = new Set([propertyId, ...apart.flatMap((row) => [row.propertyId, row.candidateId])]);
  const others = found.exact.filter((id) => !known.has(id));
  if (others.length) throw new AppError("POSSIBLE_MATCH", { extra: { candidates: [], hidden: others.length } });
  const { possible } = found.exact.length ? await findMatches(trx, input, at, { different: true }) : found;

  for (const { key, kind } of keys) {
    if (old.includes(key) && (await rename(retired(key), key))) continue;
    await trx
      .insertInto("propertyIdentity")
      .values({ key, kind, propertyId })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }

  for (const candidate of possible.filter((row) => !known.has(row.id))) {
    const asked = await trx
      .selectFrom("matchDecision")
      .where((eb) =>
        eb.or([
          eb.and({ propertyId, candidateId: candidate.id }),
          eb.and({ propertyId: candidate.id, candidateId: propertyId }),
        ]),
      )
      .select("id")
      .limit(1)
      .executeTakeFirst();
    if (asked) continue;
    const { metres, overlaps, unknown, score } = candidate;
    await trx
      .insertInto("matchDecision")
      .values({
        propertyId,
        candidateId: candidate.id,
        score,
        signals: JSON.stringify({ metres, overlaps, unknown }),
        outcome: "waiting",
      })
      .execute();
  }
}

/** What was decided or seen at the old pin or with the old area says nothing about the new one. */
async function endOldDecisions(trx: Trx, offerIds: string[]) {
  if (!offerIds.length) return;
  for (const table of ["siteVisit", "liveVideoCheck"] as const) {
    await trx
      .updateTable(table)
      .set({ expiresAt: sql`least(expires_at, now())` })
      .where("offerId", "in", offerIds)
      .where("result", "=", "passed")
      .execute();
  }
  await trx
    .updateTable("offerCheck")
    .set({ decidedBy: null, decidedAt: null })
    .where("offerId", "in", offerIds)
    .where("kind", "=", "location")
    .execute();
}

/** Returns the sellers of the property. */
async function apply(trx: Trx, id: string, propertyId: string, proposed: Proposed): Promise<string[]> {
  // Offers before the property, in the order the checks lock them.
  const offers = await trx
    .selectFrom("offer")
    .where("propertyId", "=", propertyId)
    .where("status", "in", ["draft", "checking", "live", "paused"])
    .select(["id", "sellerId", "status"])
    .orderBy("id")
    .forUpdate()
    .execute();
  const property = await loadProperty(trx, propertyId);
  if (property.status === "merged") throw new AppError("WRONG_STEP");

  const before = factsOf(property);
  const { areaSqft, details, ...plain } = proposed;
  const input: PropertyInput = {
    ...before,
    ...plain,
    ...(areaSqft !== undefined && { area: { value: areaSqft, unit: "sqft" } }),
    details: { ...before.details, ...details },
  };
  const { complete } = checked(input);
  const place = await findPlace(trx, property.localityId);
  await refuseWrongPlace(trx, place, input);
  if (proposed.typedAddress !== undefined) refuseWords(proposed.typedAddress);

  const moved =
    input.latitude !== before.latitude ||
    input.longitude !== before.longitude ||
    JSON.stringify(input.boundary) !== JSON.stringify(before.boundary);
  const resized = areaSqft !== undefined && areaSqft !== Number(property.areaSqft);
  const keysOf = (facts: PropertyInput) => (complete ? identityKeys(facts, place).map(({ key }) => key) : []);
  const old = keysOf(before);
  if (complete && (moved || resized || old.join() !== keysOf(input).join())) {
    await rekey(trx, id, propertyId, old, input, place);
  }

  await trx
    .updateTable("property")
    .set((eb) => ({
      typedAddress: input.typedAddress,
      pinCode: input.pinCode,
      latitude: input.latitude,
      longitude: input.longitude,
      ...(moved && { locationFrom: "map" }),
      areaSqft: resized ? sqft(input.area) : property.areaSqft,
      bedrooms: input.bedrooms ?? null,
      details: sql`details || ${JSON.stringify({ ...details, ...(resized && { area: input.area }) })}::jsonb`,
      ...(proposed.boundary && {
        boundary: polygonText(proposed.boundary),
        boundaryGeojson: JSON.stringify({
          type: "Polygon",
          coordinates: [[...proposed.boundary, proposed.boundary[0]]],
        }),
      }),
      updatedAt: now,
      version: eb("version", "+", 1),
    }))
    .where("id", "=", propertyId)
    .execute();
  // Or the old facts would come back when the right of a seller is proved.
  const corrected = {
    ...plain,
    ...(resized && { area: input.area }),
    ...(moved && { locationFrom: "map" }),
  };
  await asSystem(() =>
    trx
      .updateTable("propertySubmission")
      .set({
        facts: sql`facts || ${JSON.stringify(corrected)}::jsonb
          || jsonb_build_object('details', coalesce(facts -> 'details', '{}') || ${JSON.stringify(details ?? {})}::jsonb)`,
      })
      .where("propertyId", "=", propertyId)
      .where("usedAt", "is", null)
      .execute(),
  );

  if (moved || resized) {
    await endOldDecisions(
      trx,
      offers.map((offer) => offer.id),
    );
  }
  for (const offer of offers) {
    if (offer.status === "draft") continue;
    // The smallest farm a state allows holds after a correction too.
    if (resized) {
      await refuseUnlawful(trx, (await loadOffer(trx, offer.id))!).catch((error) => {
        if (error.code === "PLOT_TOO_SMALL") throw error;
      });
    }
    // The reviewer of the correction has seen the new place, so the approval holds.
    await trx
      .updateTable("offerCheck")
      .set({ evidence: null })
      .where("offerId", "=", offer.id)
      .where("kind", "=", "approval")
      .where("result", "=", "passed")
      .execute();
    await evaluateOffer(trx, offer.id);
  }
  return offers.map((offer) => offer.sellerId);
}

export function corrections(app: FastifyInstance) {
  app.post("/staff/corrections/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("propertyCorrection")
        .where("id", "=", id)
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.requestedBy, row.propertyId);
      if (row.result !== "pending") throw new AppError("WRONG_STEP");
      const { apart: _, ...proposed } = row.proposed as unknown as Proposed;
      const changes = body.result === "passed" && Object.keys(proposed).length > 0;
      const sellers = changes ? await apply(trx, id, row.propertyId, proposed) : [];
      await trx
        .updateTable("propertyCorrection")
        .set({ result: body.result, note: body.reason, decidedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, `correction.${body.result}`, { type: "property", id: row.propertyId }, body.reason);
      for (const seller of new Set([row.requestedBy, ...sellers])) {
        const template = seller === row.requestedBy ? `correction_${body.result}` : "facts_changed";
        await notify(trx, seller, "offers", template, `correction:${id}`, {
          propertyId: row.propertyId,
          reason: body.reason,
        });
      }
      return { result: body.result };
    });
  });
}
