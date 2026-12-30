/** How one listing is saved, whether it was typed in or came from a file. */
import { lock, now, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { keepFacts } from "../../facts.ts";
import type { Person } from "../../http.ts";
import { checkProject, joinOrCreate, type PropertyInput } from "../../matching.ts";
import { officeFor } from "../../office.ts";
import { refuseOrdered } from "../../removal-orders.ts";
import { settings } from "../../settings.ts";
import { visibility } from "../../visibility.ts";
import { brokerageOf, OPEN, ownershipOf, type terms } from "./shared.ts";

export const SELLER_ROLES = ["owner", "representative", "broker", "builder"] as const;
export const INTENTS = ["sale", "rent"] as const;

/** An owner sells for themself, a broker or builder for the office they work in. */
export const forOffice = (role: string) => role === "broker" || role === "builder";

/** The seller's yes to a public exact place names the text it was given to. */
export function agreed(text: string | undefined) {
  if (text === settings.publicPlaceText) return { publicPlaceAgreedAt: now, publicPlaceText: text };
  throw new AppError("BAD_REQUEST", {
    fields: { publicPlace: "Agree that the exact place is shown on the map" },
    problems: { publicPlace: { code: "public_place" } },
  });
}

/** An offer joins a page that everyone can see, or a property where this person has offered before. */
async function mayJoin(trx: Trx, person: Person, propertyId: string): Promise<boolean> {
  if ((await visibility(trx, propertyId)).page !== "hidden") return true;
  const own = await trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .where("offer.propertyId", "=", propertyId)
    .where("offer.sellerId", "=", person.id)
    .where("property.status", "!=", "merged")
    .select("offer.id")
    .limit(1)
    .executeTakeFirst();
  return own !== undefined;
}

export interface Listing {
  intent: (typeof INTENTS)[number];
  sellerRole: (typeof SELLER_ROLES)[number];
  property?: PropertyInput;
  propertyId?: string;
  projectId?: string;
  /** The seller has seen the possible matches and says this is another place. */
  different: boolean;
  terms: Partial<ReturnType<typeof terms.parse>>;
}

/** A paying guest house is only to let, by its owner or by an operator with a lease. */
function refusePg(type: string, { intent, sellerRole, terms: given }: Listing) {
  if (type !== "pg") return;
  const field =
    intent !== "rent"
      ? "intent"
      : sellerRole !== "owner" && sellerRole !== "representative"
        ? "sellerRole"
        : given.pricePaise || given.depositPaise
          ? "terms.pricePaise"
          : null;
  if (!field) return;
  throw new AppError("BAD_REQUEST", {
    fields: { [field]: "A paying guest house is to let, by its owner or operator, with a price for each kind of room" },
    problems: { [field]: { code: "wrong_choice" } },
  });
}

/** Saves the draft, on the property its facts describe or on the one that was chosen. */
export async function saveOffer(trx: Trx, person: Person, yes: ReturnType<typeof agreed>, listing: Listing) {
  const { property, intent, sellerRole, different } = listing;
  const priced = brokerageOf(sellerRole, listing.terms, "terms.brokeragePaise");
  let target = { propertyId: listing.propertyId!, joined: true };
  if (property) target = await joinOrCreate(trx, person, property, different);
  else if (!(await mayJoin(trx, person, listing.propertyId!))) throw new AppError("NOT_FOUND");
  else if (listing.projectId) await checkProject(trx, listing.propertyId!, listing.projectId);
  const { type } = await trx
    .selectFrom("property")
    .where("id", "=", target.propertyId)
    .select("type")
    .executeTakeFirstOrThrow();
  refusePg(type, listing);
  const given = ownershipOf({ type, intent }, priced, "terms.ownership");
  // An order about a removed offer of this seller holds against a new one for the same place too.
  const removed = await trx
    .selectFrom("offer")
    .where("propertyId", "=", target.propertyId)
    .where("sellerId", "=", person.id)
    .where("status", "=", "removed")
    .select("id")
    .execute();
  await refuseOrdered(trx, [target.propertyId, ...removed.map(({ id }) => id)]);
  await lock(trx, `offer|${target.propertyId}|${person.id}|${intent}`);
  const already = await trx
    .selectFrom("offer")
    .where("propertyId", "=", target.propertyId)
    .where("sellerId", "=", person.id)
    .where("intent", "=", intent)
    .where("status", "in", [...OPEN])
    .select("id")
    .executeTakeFirst();
  if (already) throw new AppError("ALREADY_LISTED", { extra: { offerId: already.id } });
  const { id } = await trx
    .insertInto("offer")
    .values({
      ...given,
      ...yes,
      propertyId: target.propertyId,
      sellerId: person.id,
      sellerRole,
      organisationId: forOffice(sellerRole) ? await officeFor(trx, "list") : null,
      intent,
      // Others share this record, so the project they name waits until their right is proved.
      claimedProjectId: target.joined ? (property ?? listing).projectId : null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (property) await keepFacts(trx, target.propertyId, id, person.id, property);
  return { id, ...target };
}
