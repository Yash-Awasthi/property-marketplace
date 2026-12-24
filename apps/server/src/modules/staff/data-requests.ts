import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { reason } from "./shared.ts";

export function dataRequests(app: FastifyInstance) {
  app.post("/staff/data-requests/:id/complete", async (request) => {
    staff(request, "support");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("dataRequest")
        .set({ completedAt: now })
        .where("id", "=", id)
        .where("completedAt", "is", null)
        .returning(["accountId", "kind"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, `data_request.${row.kind}`, { type: "account", id: row.accountId }, body.reason);
      await notify(trx, row.accountId, "security", "data_request_done", `data:${id}`, { kind: row.kind });
      return { completed: true };
    });
  });
}
