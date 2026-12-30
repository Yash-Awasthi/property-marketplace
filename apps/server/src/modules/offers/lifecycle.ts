import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, type Person, signedIn } from "../../http.ts";
import { announce } from "../../live.ts";
import { notify } from "../../notify.ts";
import { publicChanged } from "../../public-change.ts";
import {
  asksOwnership,
  consentsOf,
  evaluateOffer,
  loadOffer,
  missingTerms,
  refuseUnlawful,
  setStatus,
} from "../../publishing.ts";
import { refuseOrderedOffer } from "../../removal-orders.ts";
import { lockSubject, regroup } from "../../report-groups.ts";
import { askAgain, askOwner, consentingOwner, lockSale, ownerSays, type SaleReason } from "../../sales.ts";
import { settings } from "../../settings.ts";
import { changeWaits, lookAtPrice } from "../../trust.ts";
import { checkedOwner } from "./claims.ts";
import { reportDeal, undoDeals } from "./deals.ts";
import { preview } from "./preview.ts";
import { changeProperty, propertyChange } from "./property.ts";
import { brokerageOf, checkVersion, fullOffer, missing, OPEN, ownershipOf, ownOffer, terms } from "./shared.ts";

const FIELD: Record<string, string> = {
  price: "pricePaise",
  deposit: "depositPaise",
  maintenance: "maintenancePaise",
  available_from: "availableFrom",
  notice_period: "noticePeriodDays",
  tribal_land: "tribalLand",
  ownership: "ownership",
  brokerage: "brokeragePaise",
};

/** After draft a price or a compulsory term can be changed, never cleared. */
async function refuseCleared(trx: Trx, offerId: string, body: Partial<z.infer<typeof terms>>) {
  const offer = (await loadOffer(trx, offerId))!;
  const left = missingTerms({ ...offer, ...body });
  if (body.tribalLand === null) left.push("tribal_land");
  if (body.ownership === null && asksOwnership(offer)) left.push("ownership");
  if (body.brokeragePaise === null) left.push("brokerage");
  if (!left.length) return;
  const fields = left.map((item) => FIELD[item]!);
  throw new AppError("PRICE_NEEDED", {
    fields: Object.fromEntries(fields.map((field) => [field, "Give this term"])),
    problems: Object.fromEntries(fields.map((field) => [field, { code: "needed" }])),
    extra: { missing: left },
  });
}

/** An owner who signed on paper cannot be asked, so another price needs another paper. */
async function refuseUnsigned(trx: Trx, offerId: string, price: number) {
  const signed = await trx
    .selectFrom("authority")
    .where("offerId", "=", offerId)
    .where("kind", "=", "signed_consent")
    .where("result", "=", "passed")
    .where("revokedAt", "is", null)
    .orderBy("createdAt", "desc")
    .select(["priceLowPaise", "priceHighPaise"])
    .limit(1)
    .executeTakeFirst();
  if (!signed?.priceLowPaise || !signed.priceHighPaise) return;
  if (price >= signed.priceLowPaise && price <= signed.priceHighPaise) return;
  throw new AppError("BAD_REQUEST", {
    fields: { pricePaise: "The owner signed for another price. Send a new letter first" },
    problems: { pricePaise: { code: "outside_signed" } },
  });
}

/** Whether a price waits for the owner, whose range does not hold it. It is kept beside the offer until the answer. */
async function priceWaits(trx: Trx, offer: { id: string; sellerRole: string }, price: number) {
  if (offer.sellerRole !== "broker") return false;
  const consents = await consentsOf(trx, offer.id);
  const [newest] = consents;
  if (!newest) {
    await refuseUnsigned(trx, offer.id, price);
    return false;
  }
  const fits = consents.some(
    ({ priceLowPaise: low, priceHighPaise: high }) => low === null || high === null || (price >= low && price <= high),
  );
  if (!fits) await limit(trx, `price-asked:${offer.id}`, settings.consent.pricesPerDay, 86_400);
  await asSystem(async () => {
    await trx
      .updateTable("authority")
      .set({ askedPricePaise: null })
      .where("offerId", "=", offer.id)
      .where("askedPricePaise", "is not", null)
      .execute();
    if (!fits) await trx.updateTable("authority").set({ askedPricePaise: price }).where("id", "=", newest.id).execute();
  });
  if (fits) return false;
  await notify(trx, newest.grantedBy!, "offers", "broker_price", `price:${newest.id}:${price}`, {
    authorityId: newest.id,
  });
  return true;
}

/** In a paying guest house each kind of room has its own price and deposit. */
async function refuseForRooms(trx: Trx, propertyId: string, given: object) {
  const { type } = await trx
    .selectFrom("property")
    .where("id", "=", propertyId)
    .select("type")
    .executeTakeFirstOrThrow();
  if (type !== "pg") return;
  const field = "pricePaise" in given ? "pricePaise" : "depositPaise";
  throw new AppError("BAD_REQUEST", {
    fields: { [field]: "Set the price and deposit of each kind of room" },
    problems: { [field]: { code: "wrong" } },
  });
}

/** An owner whose title still holds. */
async function checkedOwnerOf(trx: Trx, offer: { id: string; sellerRole: string }) {
  if (offer.sellerRole !== "owner") return false;
  const passed = await trx
    .selectFrom("authority")
    .where("offerId", "=", offer.id)
    .where("result", "=", "passed")
    .where("revokedAt", "is", null)
    .where(sql<boolean>`coalesce(expires_at > now(), true)`)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  return passed !== undefined;
}

export async function updateTerms(
  trx: Trx,
  person: Person,
  id: string,
  given: Partial<z.infer<typeof terms>>,
  /** Given where the caller says which version it has seen. */
  request?: FastifyRequest,
) {
  const offer = await ownOffer(trx, person, id);
  if (request) checkVersion(request, offer.version);
  if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
  if (given.pricePaise !== undefined || given.depositPaise !== undefined)
    await refuseForRooms(trx, offer.propertyId, given);
  let body = "brokeragePaise" in given ? brokerageOf(offer.sellerRole, given) : given;
  if (body.ownership !== undefined) {
    const { type } = (await loadOffer(trx, id))!;
    body = ownershipOf({ type, intent: offer.intent, ownership: offer.ownership }, body);
  }
  if (body.pricePaise && body.pricePaise !== offer.pricePaise && (await priceWaits(trx, offer, body.pricePaise))) {
    const { pricePaise: _, ...rest } = body;
    body = rest;
  }
  const newText = body.description !== undefined && body.description !== offer.description;
  if (newText) {
    const waits = await changeWaits(trx, offer);
    const { description, ...rest } = body;
    if (waits) body = rest;
    // An older text that still waits would replace this one later.
    await trx
      .updateTable("offer")
      .set({ waitingDescription: waits ? description! : null })
      .where("id", "=", id)
      .execute();
  }
  // Before saving: the database refuses a public offer without its terms.
  if (offer.status !== "draft") await refuseCleared(trx, id, body);
  await trx
    .updateTable("offer")
    .set((eb) => ({ ...body, updatedAt: now, version: eb("version", "+", 1) }))
    .where("id", "=", id)
    .execute();
  if (offer.status !== "draft") {
    await refuseUnlawful(trx, (await loadOffer(trx, id))!);
    const changed = [
      body.description !== undefined && body.description !== offer.description && "words",
      body.description !== undefined && body.description !== offer.description && !offer.publishedAt && "approval",
      body.tribalLand !== undefined && body.tribalLand !== offer.tribalLand && "tribal_land",
    ].filter((kind): kind is string => Boolean(kind));
    // A reviewer approved the old text, not the new one.
    if (changed.length) {
      await asSystem(() =>
        trx.deleteFrom("offerCheck").where("offerId", "=", id).where("kind", "in", changed).execute(),
      );
    }
    await evaluateOffer(trx, id);
    if (body.pricePaise !== undefined && body.pricePaise !== offer.pricePaise) {
      await lookAtPrice(trx, id);
      await announce(trx, {
        type: "offer.changed",
        property: offer.propertyId,
        data: { offerId: id, pricePaise: body.pricePaise },
      });
    }
  }
  return fullOffer(trx, person, id);
}

/** The price that the owner agreed to after the broker had asked. */
export async function setPrice(trx: Trx, offer: { offerId: string; propertyId: string }, pricePaise: number) {
  const { offerId: id, propertyId } = offer;
  await trx
    .updateTable("offer")
    .set((eb) => ({ pricePaise, updatedAt: now, version: eb("version", "+", 1) }))
    .where("id", "=", id)
    .execute();
  const loaded = (await loadOffer(trx, id))!;
  if (loaded.status === "draft") return;
  await refuseUnlawful(trx, loaded);
  await evaluateOffer(trx, id);
  await lookAtPrice(trx, id);
  await announce(trx, { type: "offer.changed", property: propertyId, data: { offerId: id, pricePaise } });
}

export async function submitOffer(trx: Trx, person: Person, id: string) {
  const offer = await ownOffer(trx, person, id);
  // What staff paused, only staff bring back.
  if (offer.status !== "draft" || offer.staffHold || offer.claim) throw new AppError("WRONG_STEP");
  await refuseOrderedOffer(trx, id, offer.propertyId);
  const left = await missing(trx, id);
  if (left.length) throw new AppError("INCOMPLETE", { extra: { missing: left } });
  await refuseUnlawful(trx, (await loadOffer(trx, id))!);
  // Whoever sends it in says that it is available.
  await trx.updateTable("offer").set({ availabilityConfirmedAt: now }).where("id", "=", id).execute();
  await setStatus(trx, id, "checking");
  await evaluateOffer(trx, id, { sent: true });
  return fullOffer(trx, person, id);
}

export async function confirmAvailability(trx: Trx, person: Person, id: string) {
  const offer = await ownOffer(trx, person, id);
  if (offer.status !== "live" && offer.status !== "paused") throw new AppError("WRONG_STEP");
  if (offer.staffHold) throw new AppError("WRONG_STEP");
  await trx.updateTable("offer").set({ availabilityConfirmedAt: now, updatedAt: now }).where("id", "=", id).execute();
  if (offer.status === "paused") {
    await setStatus(trx, id, "checking");
    await evaluateOffer(trx, id);
  }
  return fullOffer(trx, person, id);
}

export async function closeOffer(
  trx: Trx,
  person: Person,
  id: string,
  reason: "sold" | "let" | "withdrawn",
  /** The chat with the buyer, when it was sold through this site. */
  conversationId?: string,
) {
  const sale = await trx.selectFrom("offer").where("id", "=", id).select(["propertyId", "intent"]).executeTakeFirst();
  if (sale) await lockSale(trx, sale);
  const offer = await ownOffer(trx, person, id);
  if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
  if ((reason === "sold") !== (offer.intent === "sale") && reason !== "withdrawn") throw new AppError("WRONG_STEP");
  // Its beds are let one by one, and none of them is a deal about the house.
  if (reason !== "withdrawn" && (await loadOffer(trx, id))!.type === "pg") throw new AppError("WRONG_STEP");
  if (offer.claim && reason !== "withdrawn") {
    if (!(await checkedOwner(trx, person.id, offer.propertyId))) throw new AppError("WRONG_STEP");
    const said = await ownerSays(trx, offer, reason, person.id);
    await setStatus(trx, id, "closed", reason);
    return { ...said, closed: [id, ...said.closed] };
  }
  const wasPublic = offer.publishedAt !== null;
  await setStatus(trx, id, "closed", reason);
  if (reason === "withdrawn" || !wasPublic) return { closed: [id] };
  await reportDeal(trx, offer, reason, conversationId);

  if (await checkedOwnerOf(trx, offer)) {
    const said = await ownerSays(trx, offer, reason, person.id);
    return { ...said, closed: [id, ...said.closed] };
  }
  const owner = offer.sellerRole === "broker" ? await consentingOwner(trx, id) : null;
  if (owner && owner !== person.id) await askOwner(trx, id, person.id, owner, reason);
  const owners = await trx
    .selectFrom("offer")
    .where("propertyId", "=", offer.propertyId)
    .where("intent", "=", offer.intent)
    .where("status", "in", ["checking", "live", "paused"])
    .where("sellerRole", "=", "owner")
    .select(["id", "sellerId"])
    .orderBy("id")
    .execute();
  for (const other of owners) {
    // The owner who was asked above gets one notice, not two.
    if (other.sellerId === owner) continue;
    await notify(trx, other.sellerId, "offers", "confirm_sold", `sold:${id}`, { offerId: other.id, reason });
  }
  return { closed: [id], ownerMustConfirm: true };
}

export async function lifecycle(app: FastifyInstance) {
  const { db } = app;

  app.patch("/offers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const body = terms.partial().parse(request.body);
    return change(request, (trx, person) => updateTerms(trx, person, id, body, request));
  });

  app.patch("/offers/:id/property", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const body = propertyChange.parse(request.body);
    return change(request, (trx, person) => changeProperty(trx, request, person, id, body));
  });

  app.get("/offers/:id/preview", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return preview(db, person, id);
  });

  app.post("/offers/:id/submit", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, (trx, person) => submitOffer(trx, person, id));
  });

  app.post("/offers/:id/confirm-availability", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, (trx, person) => confirmAvailability(trx, person, id));
  });

  app.post("/offers/:id/close", async (request) => {
    const { id } = idParam.parse(request.params);
    const { reason, conversationId } = z
      .object({ reason: z.enum(["sold", "let", "withdrawn"]), conversationId: z.uuid().optional() })
      .parse(request.body);
    return change(request, (trx, person) => closeOffer(trx, person, id, reason, conversationId));
  });

  /** The questions that wait for this person as the owner. */
  app.get("/me/sale-reports", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("saleReport")
      .innerJoin("offer", "offer.id", "saleReport.offerId")
      .innerJoin("account", "account.id", "saleReport.reportedBy")
      .innerJoin("property", "property.id", "offer.propertyId")
      .innerJoin("locality", "locality.id", "property.localityId")
      .where("saleReport.ownerId", "=", person.id)
      .where("saleReport.answer", "is", null)
      .select([
        "saleReport.id",
        "saleReport.offerId",
        "saleReport.reason",
        "saleReport.answerBy",
        "saleReport.createdAt",
        "saleReport.byOwner",
        "account.displayName as sellerName",
        "offer.propertyId",
        "property.type",
        "locality.nameEn",
        "locality.nameHi",
      ])
      .orderBy("saleReport.answerBy")
      .execute();
    return { items };
  });

  app.post("/me/sale-reports/:id", { config: { who: "restricted" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const { answer } = z.object({ answer: z.enum(["yes", "no"]) }).parse(request.body);
    return change(request, async (trx, person) => {
      const sale = await trx
        .selectFrom("saleReport")
        .innerJoin("offer", "offer.id", "saleReport.offerId")
        .where("saleReport.id", "=", id)
        .where("saleReport.ownerId", "=", person.id)
        .select(["offer.id", "offer.propertyId", "offer.intent"])
        .executeTakeFirst();
      // The reports first, as staff who decide about one lock them.
      if (sale && answer === "no") await lockSubject(trx, sale.id);
      if (sale) await lockSale(trx, sale);
      const report = await trx
        .selectFrom("saleReport")
        .innerJoin("offer", "offer.id", "saleReport.offerId")
        .where("saleReport.id", "=", id)
        .where("saleReport.ownerId", "=", person.id)
        .select([
          "offer.id",
          "offer.propertyId",
          "offer.intent",
          "saleReport.reason",
          "saleReport.answer",
          "saleReport.byOwner",
        ])
        .forUpdate("saleReport")
        .executeTakeFirst();
      if (!report) throw new AppError("NOT_FOUND");
      if (report.answer !== null) throw new AppError("WRONG_STEP");
      await trx.updateTable("saleReport").set({ answer, answeredAt: now }).where("id", "=", id).execute();
      if (answer === "yes") {
        return ownerSays(trx, report, report.reason as SaleReason, person.id);
      }
      const hours = settings.complaint.resolveDays * 24;
      await trx
        .insertInto("complaint")
        .values({
          raisedBy: person.id,
          category: "wrong_details",
          subjectType: "offer",
          subjectId: report.id,
          description: `The seller reported this property as ${report.reason}. The owner says that it is not.`,
          acknowledgeBy: sql<Date>`now() + make_interval(hours => ${Math.min(hours, settings.complaint.acknowledgeHours)})`,
          resolveBy: sql<Date>`now() + make_interval(hours => ${hours})`,
        })
        .execute();
      await regroup(trx, "offer", report.id);
      await publicChanged(trx, [report.propertyId]);
      return { closed: [] };
    });
  });

  app.post("/offers/:id/reopen", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if ((offer.status !== "closed" && offer.status !== "expired") || offer.staffHold) {
        throw new AppError("WRONG_STEP");
      }
      await refuseOrderedOffer(trx, id, offer.propertyId);
      await lock(trx, `offer|${offer.propertyId}|${offer.sellerId}|${offer.intent}`);
      const other = await trx
        .selectFrom("offer")
        .where("propertyId", "=", offer.propertyId)
        .where("sellerId", "=", offer.sellerId)
        .where("intent", "=", offer.intent)
        .where("status", "in", [...OPEN])
        .select("id")
        .executeTakeFirst();
      if (other) throw new AppError("ALREADY_LISTED", { extra: { offerId: other.id } });
      if (offer.closedReason === "sold") await askAgain(trx, id);
      await undoDeals(trx, id);
      await setStatus(trx, id, "draft");
      return fullOffer(trx, person, id);
    });
  });
}
