/** The page of a property as a buyer would see it if this offer were public now. */
import { asSystem } from "../../acting.ts";
import { asAccount, type Db, sql } from "../../db.ts";
import type { Person } from "../../http.ts";
import { switches } from "../../settings.ts";
import { rulesFor } from "../../state-rules.ts";
import { belongs, fullOffer } from "./shared.ts";

type Full = Awaited<ReturnType<typeof fullOffer>>;
type Identity = {
  khasra?: string;
  plot?: string;
  building?: string;
  tower?: string;
  ulpin?: string;
  reraNumber?: string;
};

/** The passed checks a buyer sees beside this seller. */
async function checksOf(db: Db, offer: Full, projectNumber: string | undefined) {
  const rows = await asSystem(() =>
    db
      .selectFrom("verification")
      .where((eb) =>
        eb.or([
          eb.and([eb("accountId", "=", offer.sellerId), eb("organisationId", "is", null)]),
          ...(offer.organisationId ? [eb("organisationId", "=", offer.organisationId)] : []),
        ]),
      )
      .where("revokedAt", "is", null)
      .where("result", "=", "passed")
      .where(sql<boolean>`coalesce(expires_at > now(), true)`)
      .select(["kind", "provider", "checkedAt", "expiresAt", "reference"])
      .orderBy("kind")
      .execute(),
  );
  return rows
    .filter((check) => belongs(offer.sellerRole, check, projectNumber))
    .map(({ reference: _, ...check }) => check);
}

export async function preview(db: Db, person: Person, offerId: string) {
  // Row security shows the seller's own facts only to the seller.
  const offer = await asAccount(db, person.id, (trx) => fullOffer(trx, person, offerId));
  const {
    identity = {},
    addedBy: _,
    area: __,
    ...details
  } = offer.details as Record<string, unknown> & { identity?: Identity };
  const locality = await db
    .selectFrom("locality")
    .where("id", "=", offer.localityId)
    .select(["latitude", "longitude"])
    .executeTakeFirstOrThrow();
  const exactPlace = switches.exactPin && !offer.missing.includes("public_place");
  const media = await db
    .selectFrom("media")
    .where("offerId", "=", offerId)
    .where("state", "=", "ready")
    .select(["id", "offerId", "kind", "variants", "publicKey", "hostedUrl", "altered", "label", "hotspots", "position"])
    .orderBy(sql`case kind when 'photo' then 0 else 1 end`)
    .orderBy("position")
    .orderBy("id")
    .execute();
  const set = await db.transaction().execute((trx) => rulesFor(trx, offer.stateCode));
  // A colleague may be the one who looks.
  const seller = await db
    .selectFrom("account")
    .where("id", "=", offer.sellerId)
    .select(["displayName as name", sql<string | null>`office_name(${offer.organisationId}::uuid)`.as("office")])
    .executeTakeFirstOrThrow();
  const land = offer.type === "plot" || offer.type === "farmland";
  return {
    preview: true,
    page: "public" as const,
    id: offer.propertyId,
    type: offer.type,
    status: offer.propertyStatus,
    typedAddress: offer.typedAddress,
    pinCode: offer.pinCode,
    ...(exactPlace ? { latitude: offer.latitude, longitude: offer.longitude } : locality),
    boundaryGeojson: exactPlace ? offer.boundaryGeojson : null,
    exactPlace,
    areaSqft: offer.areaSqft,
    bedrooms: offer.bedrooms,
    details,
    identity: {
      khasra: identity.khasra,
      plot: identity.plot,
      building: identity.building,
      tower: identity.tower,
      ulpin: identity.ulpin,
      reraNumber: identity.reraNumber,
    },
    stateCode: offer.stateCode,
    localityId: offer.localityId,
    nameEn: offer.nameEn,
    nameHi: offer.nameHi,
    district: offer.district,
    available: true,
    frozen: offer.propertyStatus === "frozen",
    saved: false,
    sellers: [
      {
        offerId,
        sellerId: offer.sellerId,
        ...seller,
        role: offer.sellerRole,
        intent: offer.intent,
        pricePaise: offer.pricePaise,
        rooms: offer.rooms,
        depositPaise: offer.depositPaise,
        maintenancePaise: offer.maintenancePaise,
        brokeragePaise: offer.brokeragePaise,
        availableFrom: offer.availableFrom,
        noticePeriodDays: offer.noticePeriodDays,
        lockInMonths: offer.lockInMonths,
        yearlyIncreasePercent: offer.yearlyIncreasePercent,
        description: offer.description,
        ownership: offer.ownership,
        ownershipAt: offer.ownershipAt,
        publishedAt: offer.publishedAt,
        updatedAt: offer.updatedAt,
        availabilityConfirmedAt: offer.availabilityConfirmedAt,
        proven:
          offer.sellerRole === "owner" &&
          offer.authority.some(
            (paper) =>
              paper.kind === "title" &&
              paper.result === "passed" &&
              !paper.revokedAt &&
              (!paper.expiresAt || paper.expiresAt.getTime() > Date.now()),
          ),
        checks: await checksOf(db, offer, identity.reraNumber),
        authority: offer.authority
          .filter((paper) => paper.result === "passed" && !paper.revokedAt)
          .filter((paper) => !paper.expiresAt || paper.expiresAt.getTime() > Date.now())
          .map(({ kind }) => ({ kind })),
        papers: offer.checklist.flatMap(({ kind, result }) => (result ? [{ kind, result }] : [])),
      },
    ],
    media,
    rules: set && {
      stampDutyPercent: set.rules.stampDutyPercent,
      registrationPercent: set.rules.registrationPercent,
      reminders: set.rules.reminders,
      papers: set.rules.papers.filter((paper) => (paper.for === "land") === land),
      farmlandBuyers: offer.type === "farmland" ? set.rules.farmlandBuyers : null,
      effectiveFrom: set.effectiveFrom,
      version: set.version,
    },
  };
}
