import type { ExpressionBuilder } from "kysely";
import { bySystem } from "./acting.ts";
import { audit } from "./audit.ts";
import { sha256 } from "./crypto.ts";
import { now, sql, type Trx } from "./db.ts";
import type { CheckResult, DB, OfferStatus } from "./db-types.ts";
import { AppError } from "./errors.ts";
import { settleFacts } from "./facts.ts";
import { feeDue, takeFreePlace } from "./fees.ts";
import { metresBetween, type Point } from "./geo.ts";
import { announce } from "./live.ts";
import { boundaryDiffers, findPlace, kmOutside } from "./matching.ts";
import { numberKey } from "./names.ts";
import { notify } from "./notify.ts";
import { publicChanged } from "./public-change.ts";
import { LAND, settings, switches } from "./settings.ts";
import { rulesFor, type StateRules } from "./state-rules.ts";
import { trusted } from "./trust.ts";
import { publicTextProblems } from "./words.ts";

export const CHECKS = [
  "identity",
  "role",
  "authority",
  "location",
  "duplicate",
  "media",
  "words",
  "tribal_land",
  "ownership",
  "rera",
  "live_video",
  "site_visit",
  "capture",
  "dispute",
  // The last one: it is about what the others have let through.
  "approval",
] as const;
export type CheckKind = (typeof CHECKS)[number];
interface Outcome {
  result: CheckResult;
  reason: string | null;
  /** When it ends by itself. */
  until?: Date | string | null;
  /** The facts it was based on. A staff decision counts only while they stay the same. */
  facts?: unknown;
}

const passed: Outcome = { result: "passed", reason: null };
const notNeeded: Outcome = { result: "passed", reason: "not_needed" };
const waiting = (reason: string): Outcome => ({ result: "pending", reason });
const evidenceOf = (facts: unknown) => sha256(JSON.stringify(facts));
/** Offers paused for one of these come back by themselves when it is over. */
const HELD = ["state_closed", "account_restricted", "unpaid"];
/** The dedupe key of the question whether an offer is still available: one for each confirmation of the seller. */
export const confirmKey = sql<string>`'confirm:' || offer.id || ':' || floor(extract(epoch from offer.availability_confirmed_at) * 1000)::bigint`;
/** Starts the reason of a pause by staff, so it is told apart from the other pauses. */
export const BY_STAFF = "staff:";

interface Proof {
  result: CheckResult;
  note: string | null;
  until: Date | string | null;
  ended: boolean;
}
/** The best of several papers for the same thing: a valid one, then one that waits, then the newest. */
function bestOf(rows: Proof[]): Outcome {
  const valid = rows.find((row) => row.result === "passed" && !row.ended);
  if (valid) return { ...passed, until: valid.until };
  if (rows.some((row) => row.result === "pending")) return waiting("with_reviewer");
  const newest = rows[0];
  if (!newest) return waiting("not_started");
  return newest.result === "passed"
    ? { result: "expired", reason: "ended" }
    : { result: newest.result, reason: newest.note };
}

/** Every one must hold. The first that does not is the answer, and the earliest end counts. */
function allOf(outcomes: Outcome[]): Outcome {
  const open = outcomes.find((outcome) => outcome.result !== "passed");
  if (open) return open;
  const ends = outcomes.flatMap((outcome) => (outcome.until ? [new Date(outcome.until).getTime()] : []));
  return { ...passed, until: ends.length ? new Date(Math.min(...ends)) : null };
}

/** The identity is the seller's own. A registration may also be that of the office that offers. */
async function verification(trx: Trx, offer: Loaded, kind: string, number?: string): Promise<Outcome> {
  const rows = await trx
    .selectFrom("verification")
    .where((eb) =>
      eb.or([
        eb.and([eb("accountId", "=", offer.sellerId), eb("organisationId", "is", null)]),
        ...(offer.organisationId ? [eb("organisationId", "=", offer.organisationId)] : []),
      ]),
    )
    .where("kind", "=", kind)
    .where("revokedAt", "is", null)
    .orderBy("createdAt", "desc")
    .select([
      "result",
      "note",
      "reference",
      "expiresAt as until",
      sql<boolean>`coalesce(expires_at <= now(), false)`.as("ended"),
    ])
    .execute();
  return bestOf(number ? rows.filter((row) => row.reference && numberKey(row.reference) === numberKey(number)) : rows);
}

const loadOffer = (trx: Trx, id: string) =>
  trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .innerJoin("account", "account.id", "offer.sellerId")
    .where("offer.id", "=", id)
    .select([
      "offer.id",
      "offer.status",
      "offer.intent",
      "offer.sellerId",
      "offer.sellerRole",
      "offer.organisationId",
      "offer.pricePaise",
      "offer.depositPaise",
      "offer.maintenancePaise",
      "offer.availableFrom",
      "offer.noticePeriodDays",
      "offer.closedReason",
      "offer.description",
      "offer.tribalLand",
      "offer.ownership",
      "offer.propertyId",
      "offer.publishedAt",
      "offer.availabilityConfirmedAt",
      "offer.claimedProjectId",
      "offer.claim",
      "offer.liveCheckAsked",
      "offer.captureAskedAt",
      "offer.captureAnsweredAt",
      "property.type",
      "property.projectId",
      "property.status as propertyStatus",
      "property.stateCode",
      "property.localityId",
      "property.latitude",
      "property.longitude",
      "property.areaSqft",
      "property.pinCode",
      "property.bedrooms",
      "property.details",
      "property.boundaryGeojson",
      "property.typedAddress",
      "property.projectName",
      "account.status as sellerStatus",
      "account.deleteAfter as sellerLeaves",
    ])
    .forUpdate("offer")
    .executeTakeFirst();
type Loaded = NonNullable<Awaited<ReturnType<typeof loadOffer>>>;

/** The compulsory price and terms that are not given. The database refuses a public offer without them. */
export function missingTerms(offer: Loaded): string[] {
  const rent = offer.intent === "rent";
  return [
    offer.pricePaise === null && "price",
    rent && offer.depositPaise === null && "deposit",
    rent && offer.maintenancePaise === null && "maintenance",
    rent && offer.availableFrom === null && "available_from",
    rent && offer.noticePeriodDays === null && "notice_period",
  ].filter((item): item is string => Boolean(item));
}

/** Refuses what the law of the state does not allow, whatever a reviewer thinks. */
export async function refuseUnlawful(trx: Trx, offer: Loaded) {
  const missing = missingTerms(offer);
  if (missing.length) throw new AppError("PRICE_NEEDED", { extra: { missing } });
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

const holder = sql<string>`coalesce(authority.granted_by, offer.seller_id)`;

const identified = (eb: ExpressionBuilder<DB & { offer: DB["offer"] }, "offer">) =>
  eb.exists(
    eb
      .selectFrom("verification")
      .whereRef("verification.accountId", "=", "offer.sellerId")
      .where("verification.kind", "=", "identity")
      .where("verification.result", "=", "passed")
      .where("verification.revokedAt", "is", null)
      .where(sql<boolean>`coalesce(verification.expires_at > now(), true)`)
      .select("verification.id"),
  );

/** The titles that prove who owns a property: of an owner who sells, or of one who said yes to a broker. */
const titlesOf = (trx: Trx, propertyId: string) =>
  trx
    .selectFrom("authority")
    .innerJoin("offer", "offer.id", "authority.offerId")
    .where("offer.propertyId", "=", propertyId)
    .where("offer.status", "!=", "removed")
    .where("authority.kind", "=", "title")
    .where("authority.result", "=", "passed")
    .where("authority.revokedAt", "is", null)
    .where(sql<boolean>`coalesce(authority.expires_at > now(), true)`)
    .where((eb) => eb.or([eb("authority.grantedBy", "is not", null), eb("offer.sellerRole", "=", "owner")]))
    // Both proofs, also for a draft: anybody can send the title of another.
    .where((eb) => eb.or([eb("authority.grantedBy", "is not", null), identified(eb)]));

/** Everybody whose title for this property counts. Ask as the program: a person sees only their own papers. */
export async function ownersOf(trx: Trx, propertyId: string): Promise<string[]> {
  const rows = await titlesOf(trx, propertyId).select(holder.as("id")).distinct().orderBy("id").execute();
  return rows.map((row) => row.id);
}

/** The papers a seller must have for this property, by role. A paper of another kind does not count. */
async function authority(trx: Trx, offer: Loaded): Promise<Outcome> {
  const rows = await trx
    .selectFrom("authority")
    .where("offerId", "=", offer.id)
    .where("revokedAt", "is", null)
    .orderBy("createdAt", "desc")
    .select([
      "kind",
      "result",
      "note",
      "grantedBy",
      "expiresAt as until",
      sql<boolean>`coalesce(expires_at <= now(), false)`.as("ended"),
    ])
    .execute();
  const of = (kind: string) => bestOf(rows.filter((row) => row.kind === kind));
  const needed: Record<string, string[]> = {
    owner: ["title"],
    representative: offer.type === "pg" ? ["lease"] : ["power_of_attorney", "title"],
    broker: ["owner_consent", "signed_consent"],
    builder: [offer.type === "project" ? "rera_project" : "title"],
  };
  const kinds = needed[offer.sellerRole]!;
  if (rows.length && !rows.some((row) => kinds.includes(row.kind))) return waiting("wrong_paper");
  if (offer.sellerRole === "broker") {
    // One yes is enough. For a signed one the reviewer saw who the owner is.
    const signed = of("signed_consent");
    const asked = rows.some((row) => row.kind === "owner_consent");
    if (signed.result === "passed" || (!asked && rows.length)) return signed;
  }
  const outcome = allOf((offer.sellerRole === "broker" ? ["owner_consent"] : kinds).map(of));
  if (offer.sellerRole !== "broker" || outcome.result !== "passed") return outcome;

  // A yes is worth something only from a person who proved to be the owner.
  const owners = rows.flatMap((row) =>
    row.kind === "owner_consent" && row.result === "passed" && !row.ended && row.grantedBy ? [row.grantedBy] : [],
  );
  if (!owners.length) return waiting("owner_title_needed");
  const title = await titlesOf(trx, offer.propertyId)
    .where(holder, "in", owners)
    .select("authority.expiresAt as until")
    .orderBy(sql`authority.expires_at desc nulls first`)
    .limit(1)
    .executeTakeFirst();
  return title ? allOf([outcome, { ...passed, until: title.until }]) : waiting("owner_title_needed");
}

/** Which live checks this offer needs. */
export function liveChecksNeeded(
  offer: { type: string; liveCheckAsked: string | null },
  rule: StateRules["landChecks"] = "both",
) {
  if (!LAND.has(offer.type)) return null;
  if (rule === "video" && offer.liveCheckAsked) return "both";
  if (rule !== "asked") return rule;
  return offer.liveCheckAsked ? "either" : null;
}

/** How each live check stands. */
async function landChecks(trx: Trx, offer: Loaded, rule: StateRules["landChecks"]) {
  const wanted = liveChecksNeeded(offer, rule);
  if (!wanted) return { live_video: notNeeded, site_visit: notNeeded };
  const last = async (table: "liveVideoCheck" | "siteVisit", reason: string): Promise<Outcome> => {
    const row = await trx
      .selectFrom(table)
      .where("offerId", "=", offer.id)
      .where("cancelledAt", "is", null)
      .orderBy(sql`result = 'passed' and coalesce(expires_at > now(), true)`, "desc")
      .orderBy("createdAt", "desc")
      .select(["result", "expiresAt as until", sql<boolean>`coalesce(expires_at <= now(), false)`.as("ended")])
      .limit(1)
      .executeTakeFirst();
    if (!row || row.result === "pending") return waiting(row ? "with_reviewer" : "not_started");
    if (row.result !== "passed") return { result: row.result, reason };
    return row.ended ? { result: "expired", reason: "ended" } : { ...passed, until: row.until };
  };
  const video = wanted === "visit" ? notNeeded : await last("liveVideoCheck", "live_video");
  const visit = wanted === "video" ? notNeeded : await last("siteVisit", "visit_failed");
  if (wanted === "either") {
    if (video.result === "passed") return { live_video: video, site_visit: notNeeded };
    if (visit.result === "passed") return { live_video: notNeeded, site_visit: visit };
  }
  return { live_video: video, site_visit: visit };
}

/** What the check of a capture says of an offer that went public while none was asked for. */
const NEVER_ASKED = ["public_before", "switched_off"];

/** Whether this offer needs photos made on the spot: asked by staff, all land, and sellers who are new here. */
export async function captureNeeded(
  trx: Trx,
  offer: Pick<Loaded, "id" | "sellerId" | "type" | "publishedAt" | "captureAskedAt">,
): Promise<boolean> {
  if (offer.captureAskedAt) return true;
  if (!switches.capture) return false;
  const { rows } = await sql<{ before: boolean; flagged: boolean; approved: number; upheld: boolean }>`select
    exists (select 1 from offer_check where offer_id = ${offer.id} and kind = 'capture' and coalesce(reason, '') <> all(${[...NEVER_ASKED, "not_needed"]}::text[])) as before,
    exists (select 1 from fraud_signal where offer_id = ${offer.id} and decided_at is null) as flagged,
    (select count(*)::int from offer o where o.seller_id = ${offer.sellerId} and o.id <> ${offer.id}
      and o.published_at is not null and o.status <> 'removed') as approved,
    exists (select 1 from complaint c where c.outcome = 'upheld'
      and c.category in ('fraud', 'fake_listing', 'false_photo', 'wrong_details')
      and c.against_id = ${offer.sellerId}) as upheld`.execute(trx);
  const { before, flagged, approved, upheld } = rows[0]!;
  // What went public without one stays, whatever the seller does later. Staff can still ask.
  if (offer.publishedAt && !before) return false;
  if (LAND.has(offer.type) || flagged || upheld || approved < settings.capture.freeAfter) return true;
  return Number.parseInt(offer.id.slice(-6), 16) % settings.capture.sample === 0;
}

/** Photos and a video that were made at the pin. One made elsewhere goes to a reviewer. */
async function capture(trx: Trx, offer: Loaded): Promise<Outcome> {
  if (!(await captureNeeded(trx, offer))) {
    if (!switches.capture) return { ...passed, reason: "switched_off" };
    // Saved with its reason, or the next look would take it for one that was asked.
    const old = await trx
      .selectFrom("offerCheck")
      .where("offerId", "=", offer.id)
      .where("kind", "=", "capture")
      .select("reason")
      .executeTakeFirst();
    const before = offer.publishedAt && (!old || NEVER_ASKED.includes(old.reason ?? ""));
    return before ? { ...passed, reason: "public_before" } : notNeeded;
  }
  const asked = offer.captureAskedAt;
  const row = await trx
    .selectFrom("capture")
    .where("offerId", "=", offer.id)
    .where("sentAt", "is not", null)
    .$if(asked !== null, (query) => query.where("createdAt", ">", asked!))
    .orderBy("sentAt", "desc")
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (!row) return waiting("capture_needed");
  const shots = await trx
    .selectFrom("captureFile")
    .where("captureId", "=", row.id)
    .select(["latitude", "longitude", "accuracyM"])
    .execute();
  // A large field is entered far from its middle.
  const near = settings.capture.metres + Math.sqrt(offer.areaSqft * 0.0929);
  const far = shots.some(
    (shot) =>
      metresBetween([shot.longitude, shot.latitude], [offer.longitude, offer.latitude]) >
      near + Math.min(shot.accuracyM, 200),
  );
  const facts = [row.id, offer.latitude, offer.longitude];
  if (asked && offer.sellerRole === "owner" && (!offer.captureAnsweredAt || offer.captureAnsweredAt < asked)) {
    return { ...waiting("capture_answer"), facts };
  }
  return { ...(far ? waiting("capture_far") : passed), facts };
}

async function photos(trx: Trx, offer: Loaded): Promise<Outcome> {
  const rows = await trx
    .selectFrom("media")
    .where("offerId", "=", offer.id)
    .where("kind", "in", ["photo", "photo_360"])
    .where("addedBy", "is", null)
    .where("hiddenUntil", "is", null)
    .where("state", "in", ["ready", "checking"])
    .orderBy("id")
    .select([
      "id",
      "state",
      sql<string | null>`encode(sha256, 'hex')`.as("mark"),
      sql<boolean>`altered or altered_found`.as("edited"),
      sql<boolean>`coalesce(private_details ? 'copyOf', false)`.as("copied"),
    ])
    .execute();
  const ready = rows.filter((row) => row.state === "ready");
  const facts = ready.map((row) => [row.id, row.mark, row.edited]);
  const outcome = () => {
    if (ready.length < settings.photosNeeded[LAND.has(offer.type) ? "land" : "building"]) {
      return waiting(rows.length > ready.length ? "processing" : "more_photos");
    }
    // Drawings of a project that is not built yet are looked at by a reviewer.
    if (ready.every((row) => row.edited)) return waiting("only_edited_photos");
    return ready.some((row) => row.copied) ? waiting("copied_photo") : passed;
  };
  return { ...outcome(), facts };
}

async function wording(trx: Trx, offer: Loaded): Promise<Outcome> {
  const labels = await trx
    .selectFrom("media")
    .where("offerId", "=", offer.id)
    .where("label", "is not", null)
    .where("addedBy", "is", null)
    .orderBy("id")
    .select("label")
    .execute();
  const { identity, noReraReason } = offer.details as { identity?: { building?: string }; noReraReason?: string };
  const texts = {
    description: offer.description,
    address: offer.typedAddress,
    building: identity?.building ?? "",
    project: offer.projectName ?? "",
    reason: noReraReason ?? "",
    labels: labels.map((row) => row.label).join("\n"),
  };
  const [problem] = Object.values(publicTextProblems(texts)).flat();
  return { ...(problem ? waiting(problem) : passed), facts: texts };
}

/** A home or plot for sale. A project says it in its registration. */
export const asksOwnership = (offer: { type: string; intent: string }) =>
  offer.intent === "sale" && offer.type !== "project";

/** A loan is common and is only shown. The other answers can end a sale, so a person looks. */
function ownershipAnswers(offer: Loaded): Outcome {
  if (!asksOwnership(offer)) return notNeeded;
  const said = offer.ownership as { allAgree: string; ownerDied: string; courtCase: string } | null;
  // From before it was asked: what was public stays.
  if (!said) return offer.publishedAt ? { ...passed, reason: "public_before" } : waiting("ownership_needed");
  const { allAgree, ownerDied, courtCase } = said;
  const clear = allAgree === "yes" && ownerDied === "no" && courtCase === "no";
  return { ...(clear ? passed : waiting("ownership_answers")), facts: [allAgree, ownerDied, courtCase] };
}

/** A project shows its own registration. Many small plots side by side can mean a layout without one. */
async function registration(trx: Trx, offer: Loaded): Promise<Outcome> {
  if (offer.type === "project") {
    const { identity, noReraReason } = offer.details as { identity?: { reraNumber?: string }; noReraReason?: string };
    const number = identity?.reraNumber;
    const facts = [number ?? null, noReraReason ?? null];
    if (!number) return { ...waiting("check_reason"), facts };
    const own = offer.sellerRole === "builder" && (await verification(trx, offer, "rera_project", number));
    return own && own.result === "passed" ? { ...own, facts } : { ...waiting("check_number"), facts };
  }
  const { identity } = offer.details as { identity?: { khasra?: string } };
  // Not the group: a yes for this plot stays when the next one is added.
  const facts = [identity?.khasra ?? null, offer.latitude, offer.longitude, offer.areaSqft];
  return (await manyPlots(trx, offer)) ? { ...waiting("many_small_plots"), facts } : notNeeded;
}

/** The plots that may be one layout with this one, when there are enough of them. */
async function manyPlots(trx: Trx, offer: Loaded): Promise<string[] | null> {
  if (!LAND.has(offer.type)) return null;
  for (const group of [await sameNumber(trx, offer), await sideBySide(trx, offer)]) {
    if (group.length >= settings.smallPlots.count) return group;
  }
  return null;
}

/**
 * Plots of the size of a layout close to this one, with the same parent survey number (48/1 and 48/2), or offered
 * by the same seller, office or owner. Drafts do not count.
 */
async function sideBySide(trx: Trx, offer: Loaded): Promise<string[]> {
  const { near } = settings.smallPlots;
  if (offer.areaSqft >= near.sqft) return [];
  const parent = parentNumber(offer.details);
  const north = near.metres / 111_200;
  const east = north / Math.cos((offer.latitude * Math.PI) / 180);
  const { rows } = await sql<{
    id: string;
    latitude: number;
    longitude: number;
    details: unknown;
    together: boolean;
  }>`
    with circle as (
      select granted_by, owner_contact_hash from authority where offer_id = ${offer.id} and revoked_at is null)
    select p.id, p.latitude, p.longitude, p.details, exists (
        select 1 from offer o where o.property_id = p.id and o.status not in ('draft', 'removed') and (
          o.seller_id = ${offer.sellerId} or o.organisation_id = ${offer.organisationId}
          or exists (select 1 from authority a join circle c
            on c.granted_by in (a.granted_by, o.seller_id) or c.owner_contact_hash = a.owner_contact_hash
            where a.offer_id = o.id and a.revoked_at is null))) as together
    from property p
    where point(p.longitude, p.latitude) <@ box(point(${offer.longitude - east}, ${offer.latitude - north}),
        point(${offer.longitude + east}, ${offer.latitude + north}))
      and p.type in ('plot', 'farmland') and p.status <> 'merged' and p.area_sqft < ${near.sqft}
      and (p.id = ${offer.propertyId}
        or (p.created_at > now() - make_interval(days => ${settings.smallPlots.days})
          and exists (select 1 from offer o where o.property_id = p.id and o.status not in ('draft', 'removed'))))
    order by p.id`.execute(trx);
  return rows
    .filter(
      (row) =>
        row.id === offer.propertyId ||
        (metresBetween([row.longitude, row.latitude], [offer.longitude, offer.latitude]) <= near.metres &&
          (row.together || (parent !== null && parentNumber(row.details) === parent))),
    )
    .map((row) => row.id);
}

/** Of 48/1 and 48/2 it is 48. A number that was never divided has none. */
function parentNumber(details: unknown): string | null {
  const { khasra } = (details as { identity?: { khasra?: string } }).identity ?? {};
  const [parent, part] = khasra ? numberKey(khasra).split("/") : [];
  return parent && part ? parent : null;
}

/** Small plots cut from the same survey number, however it is written. */
async function sameNumber(trx: Trx, offer: Loaded): Promise<string[]> {
  const { identity } = offer.details as { identity?: { khasra?: string } };
  if (!identity?.khasra || offer.areaSqft >= settings.smallPlots.sqft) return [];
  const rows = await trx
    .selectFrom("property")
    .where("localityId", "=", offer.localityId)
    .where("type", "in", ["plot", "farmland"])
    .where("status", "!=", "merged")
    .where("areaSqft", "<", settings.smallPlots.sqft)
    .where("createdAt", ">", sql<Date>`now() - make_interval(days => ${settings.smallPlots.days})`)
    .orderBy("id")
    .select(["id", sql<string | null>`details -> 'identity' ->> 'khasra'`.as("khasra")])
    .execute();
  const key = numberKey(identity.khasra);
  return rows.filter((row) => row.khasra && numberKey(row.khasra) === key).map((row) => row.id);
}

/** The answered requests of a broker that still count, newest first. */
export const consentsOf = bySystem((trx: Trx, offerId: string) =>
  trx
    .selectFrom("authority")
    .where("offerId", "=", offerId)
    .where("kind", "=", "owner_consent")
    .where("grantedBy", "is not", null)
    .where("revokedAt", "is", null)
    .where("result", "in", ["pending", "passed"])
    .where(sql<boolean>`coalesce(expires_at > now(), true)`)
    .select(["id", "grantedBy", "priceLowPaise", "priceHighPaise"])
    .orderBy("createdAt", "desc")
    .execute(),
);

/** Everybody whose identity and title for this property have passed, and whether a reviewer saw them on one paper with another. */
export async function provenOwners(trx: Trx, propertyId: string) {
  return trx
    .selectFrom("offer")
    .innerJoin("authority", "authority.offerId", "offer.id")
    .where("offer.propertyId", "=", propertyId)
    .where("offer.sellerRole", "=", "owner")
    .where((eb) =>
      eb.or([
        eb("offer.status", "in", ["checking", "live", "paused"]),
        eb.and([eb("offer.claim", "=", true), eb("offer.status", "=", "draft")]),
      ]),
    )
    .where("authority.kind", "=", "title")
    .where("authority.revokedAt", "is", null)
    .where("authority.result", "=", "passed")
    .where(sql<boolean>`coalesce(authority.expires_at > now(), true)`)
    .where((eb) => identified(eb))
    .select(["offer.sellerId as id", sql<boolean>`bool_or(authority.joint)`.as("joint")])
    .groupBy("offer.sellerId")
    .orderBy("offer.sellerId")
    .execute();
}

/** Two owners who are not on one paper make a dispute. */
export const inDispute = (owners: { joint: boolean }[]) => owners.filter((owner) => !owner.joint).length > 1;

async function dispute(trx: Trx, offer: Loaded): Promise<Outcome & { rivals: string[] }> {
  const proven = await provenOwners(trx, offer.propertyId);
  const owners = proven.map((owner) => owner.id);
  const apart = inDispute(proven);
  const facts = { owners, frozen: offer.propertyStatus === "frozen" };
  if (offer.propertyStatus === "frozen") return { ...waiting("ownership_question"), facts, rivals: [] };
  if (offer.sellerRole !== "owner") return { ...passed, facts, rivals: [] };
  if (owners.includes(offer.sellerId)) {
    return { ...(apart ? waiting("ownership_question") : passed), facts, rivals: apart ? owners : [] };
  }
  // A claim without proof changes nothing for the others. Staff see it beside the new offer.
  return { ...(owners.length ? waiting("rival_claim") : passed), facts, rivals: [] };
}

/** Where the state lets a broker offer this kind of property without a RERA registration. */
const brokerFree = (offer: Loaded, rules: StateRules | undefined) =>
  !offer.projectId && !offer.claimedProjectId && Boolean(rules?.brokerWithoutRera?.some((type) => type === offer.type));

async function check(trx: Trx, offer: Loaded, rules: StateRules | undefined) {
  const { sellerRole } = offer;
  const roles =
    sellerRole === "broker"
      ? brokerFree(offer, rules)
        ? []
        : ["rera_agent"]
      : sellerRole === "builder"
        ? ["business", ...(offer.type === "project" ? ["rera_project"] : [])]
        : [];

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
  const { identity } = offer.details as { identity?: { khasra?: string } };
  const { rivals, ...disputed } = await dispute(trx, offer);
  const results: Record<CheckKind, Outcome> = {
    identity: await verification(trx, offer, "identity"),
    role: roles.length ? allOf(await Promise.all(roles.map((kind) => verification(trx, offer, kind)))) : notNeeded,
    authority: await authority(trx, offer),
    location: {
      ...location,
      facts: [offer.localityId, offer.latitude, offer.longitude, offer.areaSqft, boundary ?? null],
    },
    duplicate: undecided ? waiting("possible_duplicate") : passed,
    media: await photos(trx, offer),
    words: await wording(trx, offer),
    tribal_land: {
      ...(rules?.tribalLandReview === false || offer.tribalLand === "no" ? passed : waiting("tribal_land")),
      facts: [offer.tribalLand, offer.localityId, identity?.khasra ?? null],
    },
    ownership: ownershipAnswers(offer),
    rera: await registration(trx, offer),
    ...(await landChecks(trx, offer, rules?.landChecks)),
    capture: await capture(trx, offer),
    dispute: disputed,
    approval: notNeeded,
  };
  return { results, rivals };
}

/** Whether a person looks at the whole listing first. A place or size that changes asks again. */
async function approval(trx: Trx, offer: Loaded): Promise<(open: boolean) => Outcome> {
  if (!switches.approval) return () => notNeeded;
  const facts = [offer.localityId, offer.latitude, offer.longitude, offer.areaSqft, offer.boundaryGeojson ?? null];
  const flagged = await trx
    .selectFrom("fraudSignal")
    .where("offerId", "=", offer.id)
    .where("decidedAt", "is", null)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  const free = !LAND.has(offer.type) && !flagged && (await trusted(trx, offer.sellerId));
  // The end of an id is random, so the sample is the same at every look.
  const sampled = Number.parseInt(offer.id.slice(-6), 16) % settings.approval.sample === 0;
  return (open) => {
    if (open) return { ...waiting("after_checks"), facts };
    if (!free) return { ...waiting("to_approve"), facts };
    return { result: "passed", reason: sampled ? "sampled" : "verified_seller", facts };
  };
}

/** What staff paused stays held through every later status. Only staff lift it, or remove the offer. */
export async function setStatus(trx: Trx, offerId: string, status: OfferStatus, reason: string | null = null) {
  const row = await trx
    .updateTable("offer")
    .set((eb) => ({
      status,
      closedReason: reason,
      ...(reason?.startsWith(BY_STAFF) && { staffHold: reason }),
      ...(status === "removed" && { staffHold: null }),
      updatedAt: now,
      version: eb("version", "+", 1),
    }))
    .where("id", "=", offerId)
    .returning(["propertyId", "sellerId", "sellerRole", "pricePaise"])
    .executeTakeFirstOrThrow();
  await announce(trx, { type: "offer.changed", property: row.propertyId, data: { offerId, status } });
  await publicChanged(trx, [row.propertyId]);
  // The offers of brokers can rest on the title of this owner.
  if (status === "removed" && row.sellerRole === "owner") await evaluateBrokers(trx, row.propertyId);
  return row;
}

const evaluateBrokers = bySystem(async (trx: Trx, propertyId: string): Promise<void> => {
  const rows = await trx
    .selectFrom("offer")
    .where("propertyId", "=", propertyId)
    .where("sellerRole", "=", "broker")
    .where("status", "in", ["checking", "live"])
    .orderBy("id")
    .select("id")
    .execute();
  for (const { id } of rows) await evaluateOffer(trx, id);
});

/** Two proven owners: new contact stops for everybody until staff have decided. */
async function freeze(trx: Trx, offer: Pick<Loaded, "propertyId">, owners: string[]) {
  await trx
    .updateTable("property")
    .set({ status: "frozen", updatedAt: now })
    .where("id", "=", offer.propertyId)
    .execute();
  await publicChanged(trx, [offer.propertyId]);
  await audit(
    trx,
    null,
    "property.freeze",
    { type: "property", id: offer.propertyId },
    "two people have proved that they own it",
  );
  for (const owner of owners) {
    await notify(trx, owner, "offers", "ownership_question", `freeze:${offer.propertyId}:${owners.join()}`, {
      propertyId: offer.propertyId,
    });
  }
}

/** A claim is never public. When it is proved, it can only agree or not with the other owners. */
async function settleClaim(trx: Trx, propertyId: string) {
  const { status } = await trx
    .selectFrom("property")
    .where("id", "=", propertyId)
    .select("status")
    .forUpdate()
    .executeTakeFirstOrThrow();
  const proven = await provenOwners(trx, propertyId);
  if (status !== "open" || !inDispute(proven)) return;
  await freeze(
    trx,
    { propertyId },
    proven.map((owner) => owner.id),
  );
  const offers = await trx
    .selectFrom("offer")
    .where("propertyId", "=", propertyId)
    .where("sellerRole", "=", "owner")
    .where("status", "in", ["checking", "live"])
    .orderBy("id")
    .select("id")
    .execute();
  for (const { id } of offers) await evaluateOffer(trx, id);
}

/**
 * Runs every check again and moves the offer: to live when all pass, or out of
 * public view when one no longer does. A decision by staff is kept as long as
 * the facts it was based on are the same.
 */
export const evaluateOffer = bySystem(evaluate);
async function evaluate(
  trx: Trx,
  offerId: string,
  { spread = true, sent = false }: { spread?: boolean /** It was a draft until now. */; sent?: boolean } = {},
): Promise<OfferStatus | null> {
  const first = await loadOffer(trx, offerId);
  if (first?.claim && first.status === "draft") await settleClaim(trx, first.propertyId);
  if (!first || !["checking", "live", "paused"].includes(first.status)) return first?.status ?? null;
  // Two claims at the same moment wait for each other here, so the second one sees the first.
  const place = await trx
    .selectFrom("property")
    .where("id", "=", first.propertyId)
    .select("status")
    .forUpdate()
    .executeTakeFirstOrThrow();
  let offer = { ...first, propertyStatus: place.status };

  const set = await rulesFor(trx, offer.stateCode);
  let { results, rivals } = await check(trx, offer, set?.rules);
  const proved = (["identity", "authority", "dispute"] as const).every((kind) => results[kind].result === "passed");
  if (proved && (await settleFacts(trx, offer))) {
    offer = { ...(await loadOffer(trx, offerId))!, propertyStatus: place.status };
    ({ results, rivals } = await check(trx, offer, set?.rules));
  }

  const settled = await trx
    .selectFrom("offerCheck")
    .where("offerId", "=", offer.id)
    .select(["kind", "result", "reason", "decidedBy", "decidedAt", "evidence"])
    .execute();
  const earlier = new Map(settled.map((row) => [row.kind, row]));
  const approve = await approval(trx, offer);
  // From before listings were approved: what was public stays.
  const last = earlier.get("approval");
  const approvedBefore = switches.approval && offer.publishedAt !== null && (!last || last.reason === "not_needed");
  let rewritten = false;
  const saved = CHECKS.map((kind) => {
    if (kind === "approval") {
      const open = CHECKS.some((other) => other !== "dispute" && other !== kind && results[other].result !== "passed");
      results.approval = approve(open);
      if (approvedBefore) results.approval = { ...results.approval, result: "passed", reason: "public_before" };
    }
    const { facts, until, ...found } = results[kind];
    const evidence = facts === undefined ? null : evidenceOf(facts);
    const old = earlier.get(kind);
    // The reviewer approved these words and photos. On a public listing a change waits alone, but in a draft it does not.
    if ((kind === "words" || kind === "media") && (sent || !offer.publishedAt) && old?.evidence && evidence) {
      rewritten ||= !evidence.equals(old.evidence);
    }
    const kept =
      (old?.decidedBy ||
        (kind === "approval" && old?.result === "passed" && old.reason !== "not_needed" && facts !== undefined)) &&
      !(kind === "approval" && rewritten) &&
      // An earlier yes says nothing about a new dispute. A no is the answer to it.
      !(kind === "dispute" && offer.propertyStatus === "frozen" && old.result !== "failed") &&
      (!old.evidence || !evidence || evidence.equals(old.evidence));
    if (kept) results[kind] = { ...results[kind], result: old.result, reason: old.reason };
    return {
      offerId: offer.id,
      kind,
      result: kept ? old.result : found.result,
      reason: kept ? old.reason : found.reason,
      decidedBy: kept ? old.decidedBy : null,
      decidedAt: kept && old.decidedBy ? (old.decidedAt ?? now) : null,
      expiresAt: kept ? null : (until ?? null),
      evidence,
    };
  });
  await trx
    .insertInto("offerCheck")
    .values(saved)
    .onConflict((conflict) =>
      conflict
        .columns(["offerId", "kind"])
        .doUpdateSet((eb) => ({
          result: eb.ref("excluded.result"),
          reason: eb.ref("excluded.reason"),
          decidedBy: eb.ref("excluded.decidedBy"),
          decidedAt: eb.ref("excluded.decidedAt"),
          expiresAt: eb.ref("excluded.expiresAt"),
          evidence: eb.ref("excluded.evidence"),
          updatedAt: sql`case when (offer_check.result, offer_check.reason) is distinct from (excluded.result, excluded.reason) then now() else offer_check.updated_at end`,
        }))
        .where(
          sql<boolean>`(offer_check.result, offer_check.reason, offer_check.decided_by, offer_check.expires_at, offer_check.evidence)
            is distinct from (excluded.result, excluded.reason, excluded.decided_by, excluded.expires_at, excluded.evidence)`,
        ),
    )
    .execute();

  const lost = earlier.get("dispute");
  if (results.dispute.result === "failed" && lost?.decidedBy) {
    await setStatus(trx, offer.id, "removed", "dispute_lost");
    await audit(trx, lost.decidedBy, "offer.remove", { type: "offer", id: offer.id }, lost.reason ?? "dispute_lost");
    await notify(trx, offer.sellerId, "offers", "offer_removed", `removed:${offer.id}`, {
      offerId: offer.id,
      reason: lost.reason ?? "dispute_lost",
    });
    return "removed";
  }
  if (offer.propertyStatus === "open" && rivals.length > 1 && results.dispute.result !== "passed") {
    await freeze(trx, offer, rivals);
  }

  // The first plots of a group were public before it was one, so they are held with the last.
  if (spread && results.rera.reason === "many_small_plots" && earlier.get("rera")?.reason !== "many_small_plots") {
    const group = await trx
      .selectFrom("offer")
      .where("propertyId", "in", (await manyPlots(trx, offer)) ?? [offer.propertyId])
      .where("id", "!=", offer.id)
      .where("status", "in", ["checking", "live"])
      .orderBy("id")
      .select("id")
      .execute();
    for (const { id } of group) await evaluateOffer(trx, id, { spread: false });
  }

  const status = await move(trx, offer, results, set);
  // Photos, papers, checks and terms of a public offer are all on its page, so any look at it counts.
  if (first.status === "live" || status === "live") await publicChanged(trx, [offer.propertyId]);
  return status;
}

/** A paying guest house without a free bed is not shown until its operator has one. */
export async function isFull(trx: Trx, offerId: string): Promise<boolean> {
  const free = await trx
    .selectFrom("pgRoom")
    .where("offerId", "=", offerId)
    .where("freeBeds", ">", 0)
    .select("sharing")
    .limit(1)
    .executeTakeFirst();
  return !free;
}

/** What must be true besides the checks. An offer held for it comes back when it is over. */
function heldFor(offer: Loaded, set: Awaited<ReturnType<typeof rulesFor>>): string | null {
  if (offer.sellerStatus !== "active" || offer.sellerLeaves) return "account_restricted";
  return set?.openToPublic ? null : "state_closed";
}

/** Hides an offer that passed everything but has no paid place, and says so once. */
async function waitsForFee(trx: Trx, offer: Loaded): Promise<boolean> {
  if (!(await feeDue(trx, offer.id))) return false;
  if (await takeFreePlace(trx, offer.id)) return false;
  if (offer.status === "paused" && offer.closedReason === "unpaid") return true;
  await setStatus(trx, offer.id, "paused", "unpaid");
  await notify(trx, offer.sellerId, "offers", "fee_needed", `fee:${offer.id}:${Date.now()}`, {
    offerId: offer.id,
    page: "places",
  });
  return true;
}

async function move(
  trx: Trx,
  offer: Loaded,
  results: Record<CheckKind, Outcome>,
  set: Awaited<ReturnType<typeof rulesFor>>,
): Promise<OfferStatus> {
  const held = heldFor(offer, set);
  if (held) {
    if (offer.status !== "live") return offer.status;
    await setStatus(trx, offer.id, "paused", held);
    await notify(trx, offer.sellerId, "offers", "offer_hidden", `held:${offer.id}:${Date.now()}`, {
      offerId: offer.id,
      check: held,
    });
    return "paused";
  }
  if (offer.status === "paused" && !HELD.includes(offer.closedReason ?? "")) return "paused";

  // Buyers still see a disputed property, but nobody new can contact its sellers.
  const blocking = CHECKS.filter((kind) => results[kind].result !== "passed" && kind !== "dispute");
  const incomplete = missingTerms(offer).length > 0;
  if (offer.status === "live" && !blocking.length && !incomplete)
    return (await waitsForFee(trx, offer)) ? "paused" : "live";
  if (offer.status === "live") {
    const [reason = "price"] = blocking;
    await setStatus(trx, offer.id, incomplete ? "draft" : "checking", reason);
    await notify(trx, offer.sellerId, "offers", "offer_hidden", `hidden:${offer.id}:${Date.now()}`, {
      offerId: offer.id,
      check: reason,
    });
    return incomplete ? "draft" : "checking";
  }
  if (blocking.length || incomplete || results.dispute.result !== "passed") {
    if (offer.status === "checking" && !incomplete) return "checking";
    // Without a price nobody can finish it but the seller.
    const status = incomplete ? "draft" : "checking";
    await setStatus(trx, offer.id, status, incomplete ? "price" : (blocking[0] ?? "dispute"));
    return status;
  }

  if (offer.type === "pg" && (await isFull(trx, offer.id))) {
    await setStatus(trx, offer.id, "paused", "full");
    return "paused";
  }
  if (await waitsForFee(trx, offer)) return "paused";
  // An offer that comes back is asked about again and has its two days, or it would be paused at once.
  await sql`update notification n set dedupe_key = n.dedupe_key || ':' || extract(epoch from now())
    from offer where offer.id = ${offer.id} and n.account_id = offer.seller_id and n.dedupe_key = ${confirmKey}`.execute(
    trx,
  );
  await trx
    .updateTable("offer")
    .set((eb) => ({
      status: "live",
      closedReason: null,
      ruleSetId: set!.id,
      authorityCheckedAt: now,
      publishedAt: sql<Date>`coalesce(published_at, now())`,
      approvedPricePaise: sql<number>`coalesce(approved_price_paise, price_paise)`,
      // Only the seller says that it is still available. The first publication follows from their own sending in.
      availabilityConfirmedAt: sql<Date>`case when published_at is null then now() else coalesce(availability_confirmed_at, now()) end`,
      updatedAt: now,
      version: eb("version", "+", 1),
    }))
    .where("id", "=", offer.id)
    .execute();
  // A seller who left closed the page at once. With a new public offer it counts its days afresh.
  await trx
    .updateTable("property")
    .set({ publicUntil: null })
    .where("id", "=", offer.propertyId)
    .where("publicUntil", "is not", null)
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

/** Checks again every open offer that one person's new evidence can change, also those of an office. */
export const evaluateSeller = bySystem(evaluateAllOf);
async function evaluateAllOf(trx: Trx, sellerId: string): Promise<void> {
  const offers = await trx
    .selectFrom("offer")
    .where(
      sql<boolean>`(seller_id = ${sellerId} or organisation_id in (select v.organisation_id from verification v where v.account_id = ${sellerId}))`,
    )
    .where((eb) =>
      eb.or([
        eb("status", "in", ["checking", "live"]),
        eb.and([eb("status", "=", "paused"), eb("closedReason", "in", HELD)]),
        eb.and([eb("status", "=", "draft"), eb("claim", "=", true)]),
      ]),
    )
    .select("id")
    .orderBy("id")
    .execute();
  for (const { id } of offers) await evaluateOffer(trx, id);
}

export { loadOffer };
