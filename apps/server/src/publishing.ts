import { audit } from "./audit.ts";
import { now, sql, type Trx } from "./db.ts";
import type { CheckResult, OfferStatus } from "./db-types.ts";
import { AppError } from "./errors.ts";
import type { Point } from "./geo.ts";
import { announce } from "./live.ts";
import { boundaryDiffers, findPlace, kmOutside } from "./matching.ts";
import { notify } from "./notify.ts";
import { LAND, settings } from "./settings.ts";
import { rulesFor } from "./state-rules.ts";
import { textProblems } from "./words.ts";

export const CHECKS = [
  "identity",
  "role",
  "authority",
  "location",
  "duplicate",
  "media",
  "words",
  "tribal_land",
  "rera",
  "live_video",
  "dispute",
] as const;
export type CheckKind = (typeof CHECKS)[number];
type Outcome = { result: CheckResult; reason: string | null };

const passed: Outcome = { result: "passed", reason: null };
const notNeeded: Outcome = { result: "passed", reason: "not_needed" };
const waiting = (reason: string): Outcome => ({ result: "pending", reason });

async function verification(trx: Trx, accountId: string, kinds: string[]): Promise<Outcome> {
  const row = await trx
    .selectFrom("verification")
    .where("accountId", "=", accountId)
    .where("kind", "in", kinds)
    .orderBy(sql`result = 'passed' and (expires_at is null or expires_at > now())`, "desc")
    .orderBy("createdAt", "desc")
    .select(["result", "note", sql<boolean>`coalesce(expires_at <= now(), false)`.as("ended")])
    .executeTakeFirst();
  if (!row) return waiting("not_started");
  if (row.result === "passed") return row.ended ? { result: "expired", reason: "ended" } : passed;
  return row.result === "pending" ? waiting("with_reviewer") : { result: row.result, reason: row.note };
}

const loadOffer = (trx: Trx, id: string) =>
  trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .where("offer.id", "=", id)
    .select([
      "offer.id",
      "offer.status",
      "offer.intent",
      "offer.sellerId",
      "offer.sellerRole",
      "offer.pricePaise",
      "offer.depositPaise",
      "offer.description",
      "offer.tribalLand",
      "offer.propertyId",
      "offer.publishedAt",
      "offer.availabilityConfirmedAt",
      "property.type",
      "property.status as propertyStatus",
      "property.stateCode",
      "property.localityId",
      "property.latitude",
      "property.longitude",
      "property.areaSqft",
      "property.details",
      "property.boundaryGeojson",
      "property.typedAddress",
    ])
    .forUpdate("offer")
    .executeTakeFirst();
type Loaded = NonNullable<Awaited<ReturnType<typeof loadOffer>>>;

/** Refuses what the law of the state does not allow, whatever a reviewer thinks. */
export async function refuseUnlawful(trx: Trx, offer: Loaded) {
  const set = await rulesFor(trx, offer.stateCode);
  if (!set?.openToPublic) throw new AppError("STATE_CLOSED");
  const { deposit, smallestFarmSqft } = set.rules;
  if (offer.intent === "rent" && deposit && offer.pricePaise && offer.depositPaise) {
    const { district } = await findPlace(trx, offer.localityId);
    if (deposit.districts.includes(district) && offer.depositPaise > offer.pricePaise * deposit.months) {
      throw new AppError("DEPOSIT_TOO_HIGH", {
        extra: { mostPaise: offer.pricePaise * deposit.months, months: deposit.months },
      });
    }
  }
  const { diverted } = offer.details as { diverted?: boolean };
  if (offer.intent === "sale" && offer.type === "farmland" && !diverted && smallestFarmSqft) {
    if (offer.areaSqft < smallestFarmSqft) throw new AppError("PLOT_TOO_SMALL", { extra: { sqft: smallestFarmSqft } });
  }
  return set;
}

async function check(trx: Trx, offer: Loaded, tribalLandReview: boolean): Promise<Record<CheckKind, Outcome>> {
  const role = { broker: ["rera_agent"], builder: ["business", "rera_project"] }[offer.sellerRole as string];

  const evidence = await trx
    .selectFrom("authority")
    .where("offerId", "=", offer.id)
    .where("revokedAt", "is", null)
    .orderBy("createdAt", "desc")
    .select(["result", "note"])
    .execute();
  const authority = evidence.some((row) => row.result === "passed")
    ? passed
    : evidence.some((row) => row.result === "pending")
      ? waiting("with_reviewer")
      : evidence[0]
        ? { result: evidence[0].result, reason: evidence[0].note }
        : waiting("not_started");

  const place = await findPlace(trx, offer.localityId);
  const boundary = (offer.boundaryGeojson as { coordinates: Point[][] } | null)?.coordinates[0]?.slice(0, -1);
  const location =
    kmOutside(place, offer) > settings.pinReviewKm
      ? waiting("far_from_place")
      : boundary && boundaryDiffers(boundary, offer.areaSqft)
        ? waiting("area_differs")
        : passed;

  const undecided = await trx
    .selectFrom("matchDecision")
    .where("propertyId", "=", offer.propertyId)
    .where("outcome", "=", "waiting")
    .select("id")
    .limit(1)
    .executeTakeFirst();

  const photos = await trx
    .selectFrom("media")
    .where("offerId", "=", offer.id)
    .where("kind", "in", ["photo", "photo_360"])
    .where("addedBy", "is", null)
    .select([
      sql<number>`count(*) filter (where state = 'ready' and not altered)`.as("ready"),
      sql<number>`count(*) filter (where state = 'checking')`.as("checking"),
      sql<boolean>`coalesce(bool_or(state = 'ready' and private_details ? 'copyOf'), false)`.as("copied"),
    ])
    .executeTakeFirstOrThrow();
  const land = LAND.has(offer.type);
  const media =
    photos.ready < settings.photosNeeded[land ? "land" : "building"]
      ? waiting(photos.checking ? "processing" : "more_photos")
      : photos.copied
        ? waiting("copied_photo")
        : passed;

  const [problem] = textProblems(`${offer.description}\n${offer.typedAddress}`);

  let rera = notNeeded;
  if (offer.type === "project") {
    const { identity } = offer.details as { identity?: { reraNumber?: string } };
    rera = identity?.reraNumber ? waiting("check_number") : waiting("check_reason");
  } else if (land && offer.areaSqft < settings.smallPlots.sqft && (await cutFromOneKhasra(trx, offer))) {
    rera = waiting("many_small_plots");
  }

  let video = notNeeded;
  if (land) {
    const done = await trx
      .selectFrom("liveVideoCheck")
      .where("offerId", "=", offer.id)
      .orderBy("createdAt", "desc")
      .select("result")
      .executeTakeFirst();
    video = !done
      ? waiting("not_started")
      : done.result === "passed"
        ? passed
        : { result: done.result, reason: "live_video" };
  }

  return {
    identity: await verification(trx, offer.sellerId, ["identity"]),
    role: role ? await verification(trx, offer.sellerId, role) : notNeeded,
    authority,
    location,
    duplicate: undecided ? waiting("possible_duplicate") : passed,
    media,
    words: problem ? waiting(problem) : passed,
    tribal_land: !tribalLandReview || offer.tribalLand === "no" ? passed : waiting("tribal_land"),
    rera,
    live_video: video,
    dispute: offer.propertyStatus === "frozen" ? waiting("ownership_question") : passed,
  };
}

/** Many small plots from one survey number can mean an unapproved layout. */
async function cutFromOneKhasra(trx: Trx, offer: Loaded): Promise<boolean> {
  const { identity } = offer.details as { identity?: { khasra?: string } };
  if (!identity?.khasra) return false;
  const { count } = await trx
    .selectFrom("property")
    .where("localityId", "=", offer.localityId)
    .where("type", "in", ["plot", "farmland"])
    .where("areaSqft", "<", settings.smallPlots.sqft)
    .where(sql<string>`details -> 'identity' ->> 'khasra'`, "=", identity.khasra)
    .where("createdAt", ">", sql<Date>`now() - make_interval(days => ${settings.smallPlots.days})`)
    .select(sql<number>`count(*)`.as("count"))
    .executeTakeFirstOrThrow();
  return count >= settings.smallPlots.count;
}

/** Two checked people who both say they own one property. */
async function findRivalOwner(trx: Trx, offer: Loaded): Promise<string | null> {
  if (offer.sellerRole !== "owner") return null;
  const claims = await trx
    .selectFrom("offer")
    .innerJoin("authority", "authority.offerId", "offer.id")
    .where("offer.propertyId", "=", offer.propertyId)
    .where("offer.sellerRole", "=", "owner")
    .where("offer.status", "in", ["checking", "live", "paused"])
    .where("authority.kind", "=", "title")
    .where("authority.revokedAt", "is", null)
    .where("authority.result", "in", ["pending", "passed"])
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom("verification")
          .whereRef("verification.accountId", "=", "offer.sellerId")
          .where("verification.kind", "=", "identity")
          .where("verification.result", "=", "passed")
          .select("verification.id"),
      ),
    )
    .select("offer.sellerId")
    .distinct()
    .execute();
  const ids = claims.map((claim) => claim.sellerId);
  return ids.includes(offer.sellerId) ? (ids.find((id) => id !== offer.sellerId) ?? null) : null;
}

export async function setStatus(trx: Trx, offerId: string, status: OfferStatus, reason: string | null = null) {
  const row = await trx
    .updateTable("offer")
    .set((eb) => ({ status, closedReason: reason, updatedAt: now, version: eb("version", "+", 1) }))
    .where("id", "=", offerId)
    .returning(["propertyId", "sellerId", "pricePaise"])
    .executeTakeFirstOrThrow();
  await announce(trx, { type: "offer.changed", property: row.propertyId, data: { offerId, status } });
  return row;
}

/**
 * Runs every check again and moves the offer: to live when all pass, or out of
 * public view when one no longer does. Decisions by staff are kept.
 */
export async function evaluateOffer(trx: Trx, offerId: string): Promise<OfferStatus | null> {
  const offer = await loadOffer(trx, offerId);
  if (!offer || !["checking", "live", "paused"].includes(offer.status)) return offer?.status ?? null;

  const rules = await rulesFor(trx, offer.stateCode);
  const results = await check(trx, offer, rules?.rules.tribalLandReview ?? true);

  const settled = await trx
    .selectFrom("offerCheck")
    .where("offerId", "=", offer.id)
    .select(["kind", "result", "reason", "decidedBy"])
    .execute();
  const disputeSettled = settled.some((row) => row.kind === "dispute" && row.decidedBy);
  if (offer.propertyStatus === "open" && !disputeSettled) {
    const rival = await findRivalOwner(trx, offer);
    if (rival) {
      await trx
        .updateTable("property")
        .set({ status: "frozen", updatedAt: now })
        .where("id", "=", offer.propertyId)
        .execute();
      await audit(
        trx,
        null,
        "property.freeze",
        { type: "property", id: offer.propertyId },
        "two people claim to own it",
      );
      for (const owner of [offer.sellerId, rival]) {
        await notify(trx, owner, "offers", "ownership_question", `freeze:${offer.propertyId}`, {
          propertyId: offer.propertyId,
        });
      }
      results.dispute = waiting("ownership_question");
    }
  }

  for (const row of settled) {
    // An expired identity or a new dispute is a new fact, so an old decision cannot cover it.
    if (row.decidedBy && row.kind in results)
      results[row.kind as CheckKind] = { result: row.result, reason: row.reason };
  }
  await trx
    .insertInto("offerCheck")
    .values(CHECKS.map((kind) => ({ offerId: offer.id, kind, ...results[kind] })))
    .onConflict((conflict) =>
      conflict
        .columns(["offerId", "kind"])
        .doUpdateSet((eb) => ({
          result: eb.ref("excluded.result"),
          reason: eb.ref("excluded.reason"),
          updatedAt: now,
        }))
        .where("offerCheck.decidedBy", "is", null)
        .where(
          sql<boolean>`(offer_check.result, offer_check.reason) is distinct from (excluded.result, excluded.reason)`,
        ),
    )
    .execute();

  // Buyers still see a disputed property, but nobody new can contact its sellers.
  const blocking = CHECKS.filter((kind) => results[kind].result !== "passed" && kind !== "dispute");
  if (offer.status === "live") {
    if (!blocking.length) return "live";
    await setStatus(trx, offer.id, "checking", blocking[0]);
    await notify(trx, offer.sellerId, "offers", "offer_hidden", `hidden:${offer.id}:${Date.now()}`, {
      offerId: offer.id,
      check: blocking[0],
    });
    return "checking";
  }
  if (offer.status === "paused" || blocking.length || results.dispute.result !== "passed" || !rules?.openToPublic) {
    return offer.status;
  }

  await trx
    .updateTable("offer")
    .set((eb) => ({
      status: "live",
      closedReason: null,
      ruleSetId: rules.id,
      authorityCheckedAt: now,
      publishedAt: sql<Date>`coalesce(published_at, now())`,
      availabilityConfirmedAt: now,
      updatedAt: now,
      version: eb("version", "+", 1),
    }))
    .where("id", "=", offer.id)
    .execute();
  await announce(trx, {
    type: "offer.changed",
    property: offer.propertyId,
    data: { offerId: offer.id, status: "live" },
  });
  await notify(trx, offer.sellerId, "offers", "offer_live", `live:${offer.id}`, {
    offerId: offer.id,
    propertyId: offer.propertyId,
  });
  return "live";
}

/** Checks again every open offer that one person's new evidence can change. */
export async function evaluateSeller(trx: Trx, sellerId: string): Promise<void> {
  const offers = await trx
    .selectFrom("offer")
    .where("sellerId", "=", sellerId)
    .where("status", "in", ["checking", "live"])
    .select("id")
    .orderBy("id")
    .execute();
  for (const { id } of offers) await evaluateOffer(trx, id);
}

export { loadOffer };
