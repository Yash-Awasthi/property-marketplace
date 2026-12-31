import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { ownFacts } from "../../facts.ts";
import type { Person } from "../../http.ts";
import { columnsOf, outline, type PropertyInput } from "../../matching.ts";
import { approvalHours } from "../../measured.ts";
import { numberKey } from "../../names.ts";
import { sellsAs } from "../../office.ts";
import { asksOwnership, isFull, loadOffer } from "../../publishing.ts";
import { HOMES, LAND, settings } from "../../settings.ts";
import { rulesFor } from "../../state-rules.ts";
import { type Visibility, visibility } from "../../visibility.ts";

/** Without an end date a proof counts until it is taken back. */
const notEnded = sql<boolean>`(expires_at is null or expires_at > now())`;

export const paise = z.int().min(0).max(1e15);
const answer = z.enum(["no", "yes", "unknown"]);
export const terms = z.strictObject({
  pricePaise: paise.min(100).nullable(),
  depositPaise: paise.nullable(),
  maintenancePaise: paise.nullable(),
  brokeragePaise: paise.nullable(),
  availableFrom: z.iso.date().nullable(),
  noticePeriodDays: z.int().min(0).max(365).nullable(),
  /** Asked for shops, offices and buildings to let. Never compulsory. */
  lockInMonths: z.int().min(0).max(600).nullable(),
  yearlyIncreasePercent: z
    .number()
    .min(0)
    .max(100)
    .transform((value) => Math.round(value * 100) / 100)
    .nullable(),
  description: z.string().trim().max(5000),
  tribalLand: answer.nullable(),
  /** Asked for a sale. Buyers see it as the words of the seller, with its day. */
  ownership: z.strictObject({ allAgree: answer, ownerDied: answer, loan: answer, courtCase: answer }).nullable(),
});

const QUESTIONS = ["allAgree", "ownerDied", "loan", "courtCase"] as const;
type Ownership = z.infer<typeof terms>["ownership"];

/** The day of the answers changes only with an answer. */
export function ownershipOf<T extends { ownership?: Ownership }>(
  offer: { type: string; intent: string; ownership?: unknown },
  given: T,
  field = "ownership",
) {
  const { ownership } = given;
  if (ownership === undefined) return given;
  if (ownership === null) return { ...given, ownershipAt: null };
  if (!asksOwnership(offer)) {
    throw new AppError("BAD_REQUEST", {
      fields: { [field]: "Only asked when a single property is for sale" },
      problems: { [field]: { code: "wrong_choice" } },
    });
  }
  const before = offer.ownership as Ownership | undefined;
  const same = before && QUESTIONS.every((key) => before[key] === ownership[key]);
  return { ...given, ...(!same && { ownershipAt: now }) };
}

/** On the listing of an owner the buyer pays no brokerage, so only a broker can ask for it. */
export function brokerageOf<T extends { brokeragePaise?: number | null }>(
  role: string,
  given: T,
  field = "brokeragePaise",
) {
  if (role === "broker") return given;
  if (given.brokeragePaise) {
    throw new AppError("BAD_REQUEST", {
      fields: { [field]: "Only a broker can ask for brokerage" },
      problems: { [field]: { code: "only_brokers" } },
    });
  }
  return { ...given, brokeragePaise: 0 };
}

export const OPEN = ["draft", "checking", "live", "paused"] as const;

/** Locks the seller's own offer, or one of their office. Others get the same answer as for one that does not exist. */
export async function ownOffer(trx: Trx, person: Person, id: string) {
  const offer = await trx
    .selectFrom("offer")
    .where("id", "=", id)
    .where(sellsAs("offer", person.id, "list"))
    .selectAll()
    .forUpdate()
    .executeTakeFirst();
  if (!offer) throw new AppError("NOT_FOUND");
  return offer;
}

/** Only checks that say something about this role and this property are shown beside an offer. */
export function belongs(
  role: string,
  { kind, reference }: { kind: string; reference: string | null },
  projectNumber: string | undefined,
) {
  if (kind === "identity") return true;
  if (role === "broker") return kind === "rera_agent";
  if (role !== "builder") return false;
  if (kind === "business") return true;
  if (kind !== "rera_project" || !projectNumber || !reference) return false;
  return numberKey(reference) === numberKey(projectNumber);
}

/** An edit names the version it was made on, so that two tabs cannot overwrite each other. */
export function checkVersion(request: FastifyRequest, version: number) {
  const seen = request.headers["if-match"]?.replace(/\D/g, "");
  if (!seen) throw new AppError("VERSION_NEEDED");
  if (Number(seen) !== version) throw new AppError("CHANGED", { extra: { version } });
}

/** Everything the seller still has to do before sending the offer. */
export async function missing(trx: Trx, offerId: string): Promise<string[]> {
  const offer = (await loadOffer(trx, offerId))!;
  const row = await trx.selectFrom("offer").where("id", "=", offerId).selectAll().executeTakeFirstOrThrow();
  const { photos } = await trx
    .selectFrom("media")
    .where("offerId", "=", offerId)
    .where("kind", "in", ["photo", "photo_360"])
    .where("addedBy", "is", null)
    .where("state", "in", ["checking", "ready"])
    .select(sql<number>`count(*)`.as("photos"))
    .executeTakeFirstOrThrow();
  const proof = await trx
    .selectFrom("authority")
    .where("offerId", "=", offerId)
    .where("revokedAt", "is", null)
    .where("result", "in", ["pending", "passed"])
    .where(notEnded)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  // A colleague may finish the offer, but not see the checks of the seller.
  const checked = await asSystem(() =>
    trx
      .selectFrom("verification")
      .where("accountId", "=", offer.sellerId)
      .where("kind", "=", "identity")
      .where("result", "in", ["pending", "passed"])
      .where(notEnded)
      .select("id")
      .limit(1)
      .executeTakeFirst(),
  );
  const rent = offer.intent === "rent";
  const house = offer.type === "pg";
  // On a page that is not public yet this seller cannot change what another left out, but may have said it.
  const bedrooms =
    HOMES.has(offer.type) && (offer.bedrooms ?? (await asSystem(() => ownFacts(trx, offerId)))?.bedrooms ?? null);
  return [
    house && (row.pricePaise === null || (await isFull(trx, offerId))) && "rooms",
    !house && row.pricePaise === null && "price",
    row.sellerRole === "broker" && row.brokeragePaise === null && "brokerage",
    rent && !house && row.depositPaise === null && "deposit",
    rent && !house && row.maintenancePaise === null && "maintenance",
    rent && !house && row.availableFrom === null && "available_from",
    rent && row.noticePeriodDays === null && "notice_period",
    row.tribalLand === null && "tribal_land",
    asksOwnership(offer) && row.ownership === null && "ownership",
    bedrooms === null && "bedrooms",
    photos < settings.photosNeeded[LAND.has(offer.type) ? "land" : "building"] && "photos",
    !proof && "authority",
    !checked && "identity",
    row.publicPlaceAgreedAt === null && "public_place",
  ].filter((item): item is string => Boolean(item));
}

interface Facts {
  identity?: PropertyInput["identity"];
  addedBy?: string;
  [more: string]: unknown;
}

/**
 * The shared record for a seller whose facts it does not hold: what its page shows to everyone, beside what they
 * said themselves. A flat number, or a pin that the page hides, was given by somebody else.
 */
function asOnPage(
  details: Facts,
  shown: Visibility,
  own: PropertyInput | null,
  centre: { latitude: number | null; longitude: number | null },
) {
  const { identity = {}, addedBy: _, ...facts } = details;
  const { khasra, plot, building, tower, ulpin, reraNumber } = identity;
  const open = shown.page === "public";
  const exact = open && shown.exactPlace;
  return {
    privateUnit: own?.identity.unit ?? null,
    details: open
      ? { ...facts, identity: own?.identity ?? { khasra, plot, building, tower, ulpin, reraNumber } }
      : { identity: {} },
    ...(!open && { typedAddress: "", pinCode: "" }),
    ...(!exact && {
      latitude: own?.latitude ?? centre.latitude,
      longitude: own?.longitude ?? centre.longitude,
      boundaryGeojson: null,
    }),
  };
}

/** The kinds of room of a paying guest house, by how many share one. */
export const roomsOf = (trx: Trx, offerId: string) =>
  trx
    .selectFrom("pgRoom")
    .where("offerId", "=", offerId)
    .select(["sharing", "pricePaise", "depositPaise", "freeBeds"])
    .orderBy("sharing")
    .execute();

export async function fullOffer(trx: Trx, person: Person, id: string) {
  const offer = await trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .innerJoin("locality", "locality.id", "property.localityId")
    .innerJoin("account", "account.id", "offer.sellerId")
    .where("offer.id", "=", id)
    .where(sellsAs("offer", person.id, "list"))
    .selectAll("offer")
    .select([
      "account.displayName as sellerName",
      "property.type",
      "property.status as propertyStatus",
      "property.typedAddress",
      "property.pinCode",
      "property.latitude",
      "property.longitude",
      "property.areaSqft",
      "property.bedrooms",
      "property.details",
      "property.boundaryGeojson",
      "property.stateCode",
      "property.privateUnit",
      "locality.id as localityId",
      "locality.nameEn",
      "locality.nameHi",
      "locality.district",
      "locality.latitude as centreLatitude",
      "locality.longitude as centreLongitude",
    ])
    .executeTakeFirst();
  if (!offer) throw new AppError("NOT_FOUND");
  const page = await visibility(trx, offer.propertyId);
  const own = await asSystem(() => ownFacts(trx, id));
  const { addedBy, ...details } = offer.details as Facts;
  // While the page is not public, this seller sees their own words and not those of another.
  if (own && page.page !== "public") {
    Object.assign(offer, columnsOf(own, offer.sellerId), {
      details: { ...own.details, area: own.area, identity: own.identity },
      boundaryGeojson: own.boundary ? outline(own.boundary) : null,
    });
  } else if (addedBy === offer.sellerId) Object.assign(offer, { details });
  else {
    const centre = { latitude: offer.centreLatitude, longitude: offer.centreLongitude };
    Object.assign(offer, asOnPage(details, page, own, centre));
  }
  const {
    boundary: _,
    centreLatitude: _latitude,
    centreLongitude: _longitude,
    ...shown
  } = offer as typeof offer & { boundary?: unknown };
  const checks = await trx
    .selectFrom("offerCheck")
    .where("offerId", "=", id)
    .select(["kind", "result", "reason", "updatedAt"])
    .execute();
  const media = await trx
    .selectFrom("media")
    .where("offerId", "=", id)
    // Photos of our staff are not the seller's to order, change or remove.
    .where("addedBy", "is", null)
    .where(sql<boolean>`rejected_reason is distinct from 'kept_aside'`)
    .select([
      "hiddenUntil",
      "id",
      "kind",
      "state",
      "variants",
      "hostedUrl",
      "altered",
      "label",
      "position",
      "bytes",
      "uploadedBytes",
      "rejectedReason",
    ])
    .orderBy("position")
    .orderBy("id")
    .execute();
  const authority = await trx
    .selectFrom("authority")
    .where("offerId", "=", id)
    .select(["id", "kind", "result", "note", "revokedAt", "expiresAt", "createdAt"])
    .select(["priceLowPaise", "priceHighPaise", "askedPricePaise"])
    // The title of an owner who said yes is theirs. The broker learns only how it stands.
    .select(sql<string | null>`case when granted_by is null then document_id end`.as("documentId"))
    .orderBy("createdAt")
    .execute();
  const activity = await trx
    .selectFrom("offerDay")
    .where("offerId", "=", id)
    .where("day", ">", sql<string>`current_date - 30`)
    .select([sql<number>`coalesce(sum(views), 0)`.as("views"), sql<number>`coalesce(sum(contacts), 0)`.as("contacts")])
    .executeTakeFirstOrThrow();
  const set = await rulesFor(trx, offer.stateCode);
  const wanted = LAND.has(offer.type) ? "land" : "building";
  const papers = await trx
    .selectFrom("offerPaper")
    .where("offerId", "=", id)
    .distinctOn("kind")
    .select(["kind", "result", "note"])
    .orderBy("kind")
    .orderBy("createdAt", "desc")
    .execute();
  const checklist = (set?.rules.papers ?? [])
    .filter((paper) => paper.for === wanted)
    .map(({ kind, en, hi }) => ({
      kind,
      en,
      hi,
      result: papers.find((paper) => paper.kind === kind)?.result ?? null,
      note: papers.find((paper) => paper.kind === kind)?.note ?? null,
    }));
  const rooms = offer.type === "pg" ? await roomsOf(trx, id) : undefined;
  return {
    ...shown,
    ...(rooms && { rooms }),
    checks,
    ...(checks.some((check) => check.kind === "approval" && check.result !== "passed") && {
      approvalHours: await approvalHours(trx),
    }),
    media,
    authority,
    checklist,
    last30Days: activity,
    missing: await missing(trx, id),
  };
}
