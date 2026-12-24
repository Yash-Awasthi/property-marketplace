import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateSeller } from "../../publishing.ts";
import { keepUntil, refuseOwnCase, verdict } from "./shared.ts";

export function verifications(app: FastifyInstance) {
  app.post("/staff/verifications/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.extend({ expiresOn: z.iso.date().optional() }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx.selectFrom("verification").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.accountId);
      if (row.result !== "pending") throw new AppError("WRONG_STEP");
      await trx
        .updateTable("verification")
        .set({
          result: body.result,
          note: body.reason,
          checkedBy: person.id,
          checkedAt: now,
          expiresAt: body.expiresOn ? new Date(`${body.expiresOn}T23:59:59+05:30`) : null,
        })
        .where("id", "=", id)
        .execute();
      if (row.documentId) await keepUntil(trx, row.documentId);
      await audit(trx, person.id, `verification.${body.result}`, { type: "account", id: row.accountId }, body.reason, {
        kind: row.kind,
      });
      await notify(trx, row.accountId, "offers", `verification_${body.result}`, `verification:${id}`, {
        kind: row.kind,
        reason: body.reason,
      });
      await evaluateSeller(trx, row.accountId);
      return { result: body.result };
    });
  });
}
