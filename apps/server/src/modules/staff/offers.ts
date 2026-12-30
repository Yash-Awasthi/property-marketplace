import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer, setStatus } from "../../publishing.ts";
import { LAND } from "../../settings.ts";
import { rulesFor } from "../../state-rules.ts";
import { captureOf } from "../offers.ts";
import { approvalMark, approvePrice, reason, refuseOwnCase, verdict } from "./shared.ts";

const DECIDABLE = [
  "location",
  "media",
  "words",
  "tribal_land",
  "ownership",
  "rera",
  "capture",
  "dispute",
  "approval",
] as const;

/** Everything a reviewer needs for one decision about a listing. */
async function summary(trx: Trx, id: string) {
  const offer = await trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .innerJoin("locality", "locality.id", "property.localityId")
    .innerJoin("account", "account.id", "offer.sellerId")
    .where("offer.id", "=", id)
    .select([
      "offer.id",
      "offer.propertyId",
      "offer.sellerId",
      "offer.sellerRole",
      "offer.intent",
      "offer.pricePaise",
      "offer.brokeragePaise",
      "offer.description",
      "offer.ownership",
      "offer.createdAt",
      "offer.liveCheckAsked",
      "offer.captureAsked",
      "offer.captureAnsweredAt",
      "property.stateCode",
      "property.type",
      "property.typedAddress",
      "property.pinCode",
      "property.areaSqft",
      "property.bedrooms",
      "property.latitude",
      "property.longitude",
      "property.boundaryGeojson",
      "property.details",
      "locality.nameEn",
      "locality.nameHi",
      "locality.district",
      "account.displayName as seller",
      "account.createdAt as sellerSince",
      sql<number | null>`(select round(l.median_paise_per_sqft * property.area_sqft) from locality_price l
        where l.locality_id = property.locality_id and l.type = property.type and l.intent = offer.intent limit 1)`.as(
        "usualPaise",
      ),
      sql<number>`(select count(*)::int from offer o where o.seller_id = offer.seller_id and o.published_at is not null and o.id <> offer.id)`.as(
        "earlierPublic",
      ),
      sql<number>`(select count(*)::int from offer o where o.seller_id = offer.seller_id and o.status = 'removed')`.as(
        "earlierRemoved",
      ),
      sql<number>`(select count(*)::int from complaint c where c.outcome = 'upheld'
        and (c.subject_id = offer.seller_id or c.subject_id in (select id from offer o where o.seller_id = offer.seller_id)))`.as(
        "upheld",
      ),
      sql<number>`(select deals from confirmed_deals(offer.seller_id))`.as("deals"),
      sql<
        string[]
      >`array(select s.kind from fraud_signal s where s.account_id = offer.seller_id and s.decided_at is null order by s.created_at)`.as(
        "signals",
      ),
    ])
    .executeTakeFirst();
  if (!offer) throw new AppError("NOT_FOUND");
  const checks = await trx
    .selectFrom("offerCheck")
    .innerJoin("offer", "offer.id", "offerCheck.offerId")
    .where("offerId", "=", id)
    .select([
      "kind",
      "result",
      "reason",
      "decidedAt",
      sql<string | null>`case when kind = 'approval' then ${approvalMark} else encode(evidence, 'hex') end`.as("mark"),
    ])
    .execute();
  const media = await trx
    .selectFrom("media")
    .where("offerId", "=", id)
    .where("state", "=", "ready")
    .where("hiddenUntil", "is", null)
    .select(["id", "kind", "variants", "altered", "label"])
    .orderBy("position")
    .orderBy("id")
    .execute();
  const capture = await captureOf(trx, offer);
  return { ...offer, checks, media, capture, mayAskCheck: !offer.liveCheckAsked && (await asksLiveCheck(trx, offer)) };
}

/** Elsewhere the state asks every seller of land for all it needs, or nobody. */
const asksLiveCheck = async (trx: Trx, offer: { type: string; stateCode: string }) =>
  LAND.has(offer.type) && ["asked", "video"].includes((await rulesFor(trx, offer.stateCode))?.rules.landChecks ?? "");

export function offers(app: FastifyInstance) {
  app.get("/staff/offers/:id/summary", async (request) => {
    const person = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    return asAccount(app.db, person.id, (trx) => summary(trx, id));
  });

  /** The new text of a public listing. `text` is the one that the reviewer has read. */
  app.post("/staff/offers/:id/text", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.extend({ text: z.string().max(5000) }).parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .where("id", "=", id)
        .select(["sellerId", "propertyId", "waitingDescription"])
        .forUpdate()
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, offer.sellerId, offer.propertyId);
      if (offer.waitingDescription !== body.text) throw new AppError("CHANGED");
      const passed = body.result === "passed";
      await trx
        .updateTable("offer")
        .set({ waitingDescription: null, ...(passed && { description: body.text }), updatedAt: now })
        .where("id", "=", id)
        .execute();
      if (passed) {
        // Read by a person, so the automatic reader does not hold it again.
        await trx
          .updateTable("offerCheck")
          .set({ result: "passed", reason: body.reason, decidedBy: person.id, decidedAt: now, evidence: null })
          .where("offerId", "=", id)
          .where("kind", "=", "words")
          .execute();
      }
      await audit(trx, person.id, `offer.text.${body.result}`, { type: "offer", id }, body.reason);
      await notify(trx, offer.sellerId, "offers", `text_${body.result}`, `text:${id}:${Date.now()}`, {
        offerId: id,
        reason: body.reason,
      });
      return { status: await evaluateOffer(trx, id) };
    });
  });

  /** Something looks wrong: the seller makes new photos on the spot, and an owner answers for the property. */
  app.post("/staff/offers/:id/capture", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .where("id", "=", id)
        .select(["sellerId", "propertyId", "status"])
        .forUpdate()
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, offer.sellerId, offer.propertyId);
      if (!["checking", "live", "paused"].includes(offer.status)) throw new AppError("WRONG_STEP");
      await trx
        .updateTable("offer")
        .set({ captureAsked: body.reason, captureAskedAt: now, updatedAt: now })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "offer.capture", { type: "offer", id }, body.reason);
      await notify(trx, offer.sellerId, "offers", "capture_asked", `capture:${id}:${Date.now()}`, { offerId: id });
      return { status: await evaluateOffer(trx, id) };
    });
  });

  /** Land in doubt: the seller shows it in a video call or to a visitor, and the offer waits for that. */
  app.post("/staff/offers/:id/live-check", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("offer.id", "=", id)
        .select(["sellerId", "propertyId", "offer.status", "liveCheckAsked", "type", "stateCode"])
        .forUpdate("offer")
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, offer.sellerId, offer.propertyId);
      const open = ["checking", "live", "paused"].includes(offer.status);
      if (!open || offer.liveCheckAsked || !(await asksLiveCheck(trx, offer))) throw new AppError("WRONG_STEP");
      await trx
        .updateTable("offer")
        .set({ liveCheckAsked: body.reason, updatedAt: now })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "offer.live_check", { type: "offer", id }, body.reason);
      await notify(trx, offer.sellerId, "offers", "live_check_asked", `live-check:${id}`, { offerId: id });
      return { status: await evaluateOffer(trx, id) };
    });
  });

  app.post("/staff/offers/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .union([
        /** `mark` is that of the case as the queue showed it. */
        verdict.extend({ check: z.enum(DECIDABLE), mark: z.string().max(100).nullable() }),
        z.object({ action: z.literal("remove"), reason }),
      ])
      .parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .where("id", "=", id)
        .select(["id", "sellerId", "propertyId", "status"])
        .forUpdate()
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, offer.sellerId, offer.propertyId);
      const subject = { type: "offer", id };

      if ("action" in body) {
        if (!["checking", "live", "paused"].includes(offer.status)) throw new AppError("WRONG_STEP");
        await setStatus(trx, id, "removed", body.reason);
        await audit(trx, person.id, "offer.remove", subject, body.reason);
        await notify(trx, offer.sellerId, "offers", "offer_removed", `removed:${id}`, {
          offerId: id,
          reason: body.reason,
        });
        return { status: "removed" };
      }

      // The seller may have changed the text, a photo or the pin since the reviewer opened the case.
      const seen = await trx
        .selectFrom("offerCheck")
        .innerJoin("offer", "offer.id", "offerCheck.offerId")
        .where("offerId", "=", id)
        .where("kind", "=", body.check)
        .select(
          body.check === "approval" ? approvalMark.as("mark") : sql<string | null>`encode(evidence, 'hex')`.as("mark"),
        )
        .executeTakeFirst();
      if ((seen?.mark ?? null) !== body.mark) throw new AppError("CHANGED");

      if (body.check === "approval") await approvePrice(trx, id);
      let targets = [id];
      if (body.check === "dispute") {
        const all = await trx
          .selectFrom("offer")
          .where("propertyId", "=", offer.propertyId)
          .where("status", "in", ["checking", "live", "paused"])
          .select("id")
          .orderBy("id")
          .execute();
        targets = body.result === "passed" ? all.map((row) => row.id) : [id];
        if (body.result === "passed") {
          await trx
            .updateTable("property")
            .set({ status: "open", updatedAt: now })
            .where("id", "=", offer.propertyId)
            .execute();
        }
      }
      await trx
        .insertInto("offerCheck")
        .values(
          targets.map((offerId) => ({
            offerId,
            kind: body.check,
            result: body.result,
            reason: body.reason,
            decidedBy: person.id,
            decidedAt: now,
            evidence: null,
          })),
        )
        .onConflict((conflict) =>
          conflict.columns(["offerId", "kind"]).doUpdateSet((eb) => ({
            result: eb.ref("excluded.result"),
            reason: eb.ref("excluded.reason"),
            decidedBy: eb.ref("excluded.decidedBy"),
            decidedAt: now,
            // The others of a dispute were last checked before it began. For the rest the mark of what was shown stays.
            evidence: body.check === "dispute" ? null : eb.ref("offerCheck.evidence"),
            updatedAt: now,
          })),
        )
        .execute();
      await audit(trx, person.id, `offer.check.${body.check}`, subject, body.reason, { result: body.result });
      if (body.result === "failed") {
        await notify(trx, offer.sellerId, "offers", "check_failed", `check:${id}:${body.check}:${Date.now()}`, {
          offerId: id,
          check: body.check,
          reason: body.reason,
        });
      }
      let status: string | null = offer.status;
      for (const target of targets) {
        const result = await evaluateOffer(trx, target);
        if (target === id) status = result;
      }
      return { status };
    });
  });
}
