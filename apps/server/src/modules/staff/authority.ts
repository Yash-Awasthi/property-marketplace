import type { FastifyInstance } from "fastify";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateOffer } from "../../publishing.ts";
import { keepUntil, refuseOwnCase, verdict } from "./shared.ts";

export function authority(app: FastifyInstance) {
  app.post("/staff/authority/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("authority")
        .innerJoin("offer", "offer.id", "authority.offerId")
        .where("authority.id", "=", id)
        .select([
          "authority.result",
          "authority.documentId",
          "authority.offerId",
          "authority.kind",
          "offer.sellerId",
          "offer.propertyId",
        ])
        .forUpdate("authority")
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      if (row.result !== "pending") throw new AppError("WRONG_STEP");
      await trx
        .updateTable("authority")
        .set({ result: body.result, note: body.reason, checkedBy: person.id, checkedAt: now })
        .where("id", "=", id)
        .execute();
      if (row.documentId) await keepUntil(trx, row.documentId);
      await audit(trx, person.id, `authority.${body.result}`, { type: "offer", id: row.offerId }, body.reason, {
        kind: row.kind,
      });
      await notify(trx, row.sellerId, "offers", `authority_${body.result}`, `authority:${id}:decided`, {
        offerId: row.offerId,
        reason: body.reason,
      });
      return { result: body.result, status: await evaluateOffer(trx, row.offerId) };
    });
  });
}
