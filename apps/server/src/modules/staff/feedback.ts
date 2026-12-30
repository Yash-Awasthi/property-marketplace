import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { refuseClaimed } from "./shared.ts";

export function feedbackDecisions(app: FastifyInstance) {
  app.post("/staff/feedback/:id/decision", async (request) => {
    staff(request, "support");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ state: z.enum(["planned", "done", "closed"]), reason: z.string().trim().min(5).max(500) })
      .parse(request.body);
    return change(request, async (trx, person) => {
      await refuseClaimed(trx, person, "feedback", id);
      const row = await trx
        .updateTable("feedback")
        .set({ state: body.state, note: body.reason, decidedBy: person.id })
        .where("id", "=", id)
        .where("state", "=", "new")
        .returning(["id", "state"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, `feedback.${body.state}`, { type: "feedback", id }, body.reason);
      return row;
    });
  });
}
