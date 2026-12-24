import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { reason, refuseOwnCase } from "./shared.ts";

export function signals(app: FastifyInstance) {
  /** A signal only asks someone to look. Acting on the person is a separate, recorded step. */
  app.post("/staff/signals/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("fraudSignal")
        .where("id", "=", id)
        .where("decidedAt", "is", null)
        .select("accountId")
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.accountId);
      await trx
        .updateTable("fraudSignal")
        .set({ decidedAt: now, decidedBy: person.id, note: body.reason })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "signal.seen", { type: "account", id: row.accountId }, body.reason, { signal: id });
      return { id };
    });
  });
}
