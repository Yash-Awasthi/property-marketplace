import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { lock, now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam } from "../../http.ts";
import { announce } from "../../live.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer, loadOffer, refuseUnlawful, setStatus } from "../../publishing.ts";
import { fullOffer, missing, OPEN, ownOffer, terms } from "./shared.ts";

function checkVersion(request: FastifyRequest, version: number) {
  const seen = request.headers["if-match"]?.replace(/\D/g, "");
  if (seen && Number(seen) !== version) throw new AppError("CHANGED", { extra: { version } });
}

export async function lifecycle(app: FastifyInstance) {
  app.patch("/offers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const body = terms.partial().parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      checkVersion(request, offer.version);
      if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
      await trx
        .updateTable("offer")
        .set((eb) => ({ ...body, updatedAt: now, version: eb("version", "+", 1) }))
        .where("id", "=", id)
        .execute();
      if (offer.status !== "draft") {
        await refuseUnlawful(trx, (await loadOffer(trx, id))!);
        const changed = [
          body.description !== undefined && body.description !== offer.description && "words",
          body.tribalLand !== undefined && body.tribalLand !== offer.tribalLand && "tribal_land",
        ].filter((kind): kind is string => Boolean(kind));
        // A reviewer approved the old text, not the new one.
        if (changed.length) {
          await trx.deleteFrom("offerCheck").where("offerId", "=", id).where("kind", "in", changed).execute();
        }
        await evaluateOffer(trx, id);
        if (body.pricePaise !== undefined && body.pricePaise !== offer.pricePaise) {
          await announce(trx, {
            type: "offer.changed",
            property: offer.propertyId,
            data: { offerId: id, pricePaise: body.pricePaise },
          });
        }
      }
      return fullOffer(trx, person, id);
    });
  });

  app.post("/offers/:id/submit", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (offer.status !== "draft") throw new AppError("WRONG_STEP");
      const left = await missing(trx, id);
      if (left.length) throw new AppError("INCOMPLETE", { extra: { missing: left } });
      await refuseUnlawful(trx, (await loadOffer(trx, id))!);
      await setStatus(trx, id, "checking");
      await evaluateOffer(trx, id);
      return fullOffer(trx, person, id);
    });
  });

  app.post("/offers/:id/confirm-availability", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (offer.status !== "live" && offer.status !== "paused") throw new AppError("WRONG_STEP");
      // What staff paused, only staff bring back.
      if (offer.closedReason?.startsWith("staff:")) throw new AppError("WRONG_STEP");
      await trx
        .updateTable("offer")
        .set({ availabilityConfirmedAt: now, updatedAt: now })
        .where("id", "=", id)
        .execute();
      if (offer.status === "paused") {
        await setStatus(trx, id, "checking");
        await evaluateOffer(trx, id);
      }
      return fullOffer(trx, person, id);
    });
  });

  app.post("/offers/:id/close", async (request) => {
    const { id } = idParam.parse(request.params);
    const { reason } = z.object({ reason: z.enum(["sold", "let", "withdrawn"]) }).parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
      if ((reason === "sold") !== (offer.intent === "sale") && reason !== "withdrawn") throw new AppError("WRONG_STEP");
      const wasPublic = offer.publishedAt !== null;
      await setStatus(trx, id, "closed", reason);
      if (reason === "withdrawn" || !wasPublic) return { closed: [id] };

      const others = await trx
        .selectFrom("offer")
        .where("propertyId", "=", offer.propertyId)
        .where("intent", "=", offer.intent)
        .where("status", "in", ["checking", "live", "paused"])
        .select(["id", "sellerId", "sellerRole"])
        .orderBy("id")
        .execute();
      const checkedOwner =
        offer.sellerRole === "owner" &&
        (await trx
          .selectFrom("authority")
          .where("offerId", "=", id)
          .where("result", "=", "passed")
          .where("revokedAt", "is", null)
          .select("id")
          .limit(1)
          .executeTakeFirst());
      if (!checkedOwner) {
        for (const owner of others.filter((other) => other.sellerRole === "owner")) {
          await notify(trx, owner.sellerId, "offers", "confirm_sold", `sold:${id}`, { offerId: owner.id, reason });
        }
        return { closed: [id], ownerMustConfirm: true };
      }
      for (const other of others) {
        await setStatus(trx, other.id, "closed", reason);
        await notify(trx, other.sellerId, "offers", "owner_closed", `closed:${other.id}`, {
          offerId: other.id,
          reason,
        });
      }
      const savers = await trx
        .selectFrom("savedProperty")
        .where("propertyId", "=", offer.propertyId)
        .select("accountId")
        .execute();
      for (const { accountId } of savers) {
        await notify(trx, accountId, "alerts", "saved_closed", `closed:${offer.propertyId}:${id}`, {
          propertyId: offer.propertyId,
          reason,
        });
      }
      return { closed: [id, ...others.map((other) => other.id)] };
    });
  });

  app.post("/offers/:id/reopen", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      if (offer.status !== "closed" && offer.status !== "expired") throw new AppError("WRONG_STEP");
      await lock(trx, `offer|${offer.propertyId}|${person.id}|${offer.intent}`);
      const other = await trx
        .selectFrom("offer")
        .where("propertyId", "=", offer.propertyId)
        .where("sellerId", "=", person.id)
        .where("intent", "=", offer.intent)
        .where("status", "in", [...OPEN])
        .select("id")
        .executeTakeFirst();
      if (other) throw new AppError("ALREADY_LISTED", { extra: { offerId: other.id } });
      await setStatus(trx, id, "draft");
      return fullOffer(trx, person, id);
    });
  });
}
