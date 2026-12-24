import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { metresBetween } from "../../geo.ts";
import { change, idParam, staff } from "../../http.ts";
import { settings } from "../../settings.ts";
import { refuseOwnCase } from "./shared.ts";

export function visits(app: FastifyInstance) {
  /** Staff photos stay with the offer and say who took them. The seller cannot change or remove them. */
  app.post("/staff/site-visits/:id/photos", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const { bytes } = z.object({ bytes: z.int().min(1).max(settings.upload.photo.bytes) }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const visit = await trx
        .selectFrom("siteVisit")
        .innerJoin("offer", "offer.id", "siteVisit.offerId")
        .where("siteVisit.id", "=", id)
        .where("siteVisit.visitedAt", "is", null)
        .select(["offer.id as offerId", "offer.sellerId", "offer.propertyId"])
        .executeTakeFirst();
      if (!visit) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, visit.sellerId, visit.propertyId);
      const day = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
      const row = await trx
        .insertInto("media")
        .values({
          offerId: visit.offerId,
          kind: "photo",
          bytes,
          addedBy: person.id,
          position: 50,
          label: `Staff visit, ${day}, staff ${person.id.slice(-6)}`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return { id: row.id, offset: 0 };
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/site-visits/:id/complete", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({
        latitude: z.number().min(6).max(38),
        longitude: z.number().min(68).max(98),
        findings: z.string().trim().min(5).max(2000),
      })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("siteVisit")
        .innerJoin("offer", "offer.id", "siteVisit.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("siteVisit.id", "=", id)
        .where("siteVisit.visitedAt", "is", null)
        .select([
          "offer.id as offerId",
          "offer.sellerId",
          "property.id as propertyId",
          "property.latitude",
          "property.longitude",
        ])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      const metres = Math.round(metresBetween([row.longitude, row.latitude], [body.longitude, body.latitude]));
      await trx
        .updateTable("siteVisit")
        .set({
          staffId: person.id,
          visitedAt: now,
          latitude: body.latitude,
          longitude: body.longitude,
          findings: JSON.stringify({ text: body.findings, metresFromPin: metres }),
        })
        .where("id", "=", id)
        .execute();
      const confirmed = metres <= settings.matchMetres.land;
      if (confirmed) {
        await trx
          .updateTable("property")
          .set({ locationFrom: "site_visit", updatedAt: now })
          .where("id", "=", row.propertyId)
          .execute();
      }
      await audit(trx, person.id, "site_visit.complete", { type: "offer", id: row.offerId }, body.findings, { metres });
      return { metresFromPin: metres, locationConfirmed: confirmed };
    });
  });
}
