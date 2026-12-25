import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer, setStatus } from "../../publishing.ts";
import { reason, refuseOwnCase, verdict } from "./shared.ts";

const DECIDABLE = ["location", "media", "words", "tribal_land", "rera", "dispute"] as const;

export function offers(app: FastifyInstance) {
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
        .where("offerId", "=", id)
        .where("kind", "=", body.check)
        .select(sql<string | null>`encode(evidence, 'hex')`.as("mark"))
        .executeTakeFirst();
      if ((seen?.mark ?? null) !== body.mark) throw new AppError("CHANGED");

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
