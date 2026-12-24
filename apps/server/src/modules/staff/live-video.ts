import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer } from "../../publishing.ts";
import { refuseOwnCase, verdict } from "./shared.ts";

export function liveVideo(app: FastifyInstance) {
  app.post("/staff/live-video/:id/complete", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict
      .extend({
        checklist: z.object({
          sellerFaceMatchesIdentity: z.boolean(),
          placeMatchesPin: z.boolean(),
          boundaryShown: z.boolean(),
          nobodyElseInPossession: z.boolean(),
        }),
      })
      .refine(
        (value) => value.result === "failed" || Object.values(value.checklist).every(Boolean),
        "Every point must be yes to pass",
      )
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("liveVideoCheck")
        .innerJoin("offer", "offer.id", "liveVideoCheck.offerId")
        .where("liveVideoCheck.id", "=", id)
        .where("liveVideoCheck.result", "=", "pending")
        .select(["offer.id as offerId", "offer.sellerId", "offer.propertyId"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      await trx
        .updateTable("liveVideoCheck")
        .set({
          result: body.result,
          checklist: JSON.stringify(body.checklist),
          reviewerId: person.id,
          completedAt: now,
        })
        .where("id", "=", id)
        .execute();
      await audit(
        trx,
        person.id,
        `live_video.${body.result}`,
        { type: "offer", id: row.offerId },
        body.reason,
        body.checklist,
      );
      await notify(trx, row.sellerId, "offers", `live_video_${body.result}`, `video:${id}`, {
        offerId: row.offerId,
        reason: body.reason,
      });
      return { result: body.result, status: await evaluateOffer(trx, row.offerId) };
    });
  });
}
