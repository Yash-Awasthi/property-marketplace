import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { asAccount, now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { countConfirmed, deliver } from "../conversations.ts";
import { reason, refuseOwnCase } from "./shared.ts";

export function heldCases(app: FastifyInstance) {
  const { db } = app;

  /** Was the message kept back rightly? One that is released is delivered now, in the name of its sender. */
  app.post("/staff/held-messages/:id/decision", async (request) => {
    const reviewer = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.strictObject({ release: z.boolean(), reason }).parse(request.body);
    const row = await asAccount(db, reviewer.id, async (trx) => {
      const found = await trx.selectFrom("heldMessage").where("id", "=", id).selectAll().executeTakeFirst();
      if (!found) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, reviewer, found.senderId);
      return found;
    });
    if (row.state !== "review" && row.state !== "sample") throw new AppError("WRONG_STEP");
    // Before the decision is saved: sending it twice makes one message, and a lost one could not be sent again.
    const delivered = row.state === "sample" || (body.release && (await deliver(db, row)));
    return change(request, async (trx, person) => {
      const state = body.release ? "released" : "confirmed";
      const saved = await trx
        .updateTable("heldMessage")
        .set({ state, decidedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .where("state", "=", row.state)
        .returning("id")
        .executeTakeFirst();
      if (!saved) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, `message.${state}`, { type: "message", id }, body.reason, { why: row.reason });
      if (row.state === "review") {
        const template = !body.release ? "message_kept_back" : delivered ? "message_released" : "message_too_late";
        await notify(trx, row.senderId, "messages", template, `held:${id}`, { conversationId: row.conversationId });
      }
      if (!body.release) await countConfirmed(trx, row.senderId);
      return { state, delivered };
    });
  });
}
