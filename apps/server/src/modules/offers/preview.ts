/** The page of a property as a buyer would see it if this offer were public now. */
import { asSystem } from "../../acting.ts";
import { asAccount, type Db, sql } from "../../db.ts";
import type { Person } from "../../http.ts";
import { numberKey } from "../../names.ts";
import { switches } from "../../settings.ts";
import { rulesFor } from "../../state-rules.ts";
import { fullOffer } from "./shared.ts";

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
  const role = offer.sellerRole;
  return rows
    .filter(({ kind, reference }) => {
      if (kind === "identity") return true;
      if (role === "broker") return kind === "rera_agent";
      if (role !== "builder") return false;
      if (kind === "business") return true;
      if (kind !== "rera_project" || !projectNumber || !reference) return false;
      return numberKey(reference) === numberKey(projectNumber);
    })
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
        name: person.name,
        role: offer.sellerRole,
        intent: offer.intent,
        pricePaise: offer.pricePaise,
        depositPaise: offer.depositPaise,
        maintenancePaise: offer.maintenancePaise,
        brokeragePaise: offer.brokeragePaise,
        availableFrom: offer.availableFrom,
        noticePeriodDays: offer.noticePeriodDays,
        lockInMonths: offer.lockInMonths,
        yearlyIncreasePercent: offer.yearlyIncreasePercent,
        description: offer.description,
        publishedAt: offer.publishedAt,
        updatedAt: offer.updatedAt,
        availabilityConfirmedAt: offer.availabilityConfirmedAt,
        checks: await checksOf(db, offer, identity.reraNumber),
        authority: offer.authority
          .filter((paper) => paper.result === "passed" && !paper.revokedAt)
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
