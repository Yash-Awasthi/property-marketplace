import type { FastifyInstance } from "fastify";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { keepUntil, refuseOwnCase, verdict } from "./shared.ts";

export function papers(app: FastifyInstance) {
  app.post("/staff/papers/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("offerPaper")
        .innerJoin("offer", "offer.id", "offerPaper.offerId")
        .where("offerPaper.id", "=", id)
        .where("offerPaper.result", "=", "pending")
        .select(["offer.sellerId", "offer.propertyId", "offerPaper.documentId"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      const saved = await trx
        .updateTable("offerPaper")
        .set({ result: body.result, note: body.reason, decidedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .returning(["id", "kind", "result"])
        .executeTakeFirstOrThrow();
      await keepUntil(trx, row.documentId);
      await audit(trx, person.id, `paper.${body.result}`, { type: "paper", id }, body.reason);
      return saved;
    });
  });
}
