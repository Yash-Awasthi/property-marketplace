import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { ownOffer } from "../offers.ts";
import { findOwn, numberParam } from "./shared.ts";

export function appeals(app: FastifyInstance) {
  app.post("/complaints/:number/appeal", async (request, reply) => {
    const { number } = numberParam.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(10).max(2000) }).parse(request.body);
    await change(request, async (trx, person) => {
      const { row } = await findOwn(trx, request, number);
      if (!row.resolvedAt || !row.decidedBy) throw new AppError("WRONG_STEP");
      const saved = await trx
        .insertInto("complaintAppeal")
        .values({ complaintId: row.id, raisedBy: person.id, reason: body.reason, firstReviewer: row.decidedBy })
        .onConflict((conflict) => conflict.doNothing())
        .returning("complaintId")
        .executeTakeFirst();
      if (!saved) throw new AppError("WRONG_STEP");
    });
    return reply.status(201).send({ number });
  });

  /** A removed seller has no complaint to appeal, so one is opened with the first decision in it. */
  app.post("/offers/:id/appeal", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(10).max(2000) }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      const removal = await trx
        .selectFrom("auditEvent")
        .where("subjectType", "=", "offer")
        .where("subjectId", "=", id)
        .where("action", "=", "offer.remove")
        .orderBy("id", "desc")
        .select(["actorId", "reason", "recordedAt"])
        .executeTakeFirst();
      if (offer.status !== "removed" || !removal?.actorId) throw new AppError("WRONG_STEP");
      const earlier = await trx
        .selectFrom("complaint")
        .innerJoin("complaintAppeal", "complaintAppeal.complaintId", "complaint.id")
        .where("complaint.subjectId", "=", id)
        .where("complaint.category", "=", "removal")
        .select("complaint.id")
        .executeTakeFirst();
      if (earlier) throw new AppError("WRONG_STEP");
      const complaint = await trx
        .insertInto("complaint")
        .values({
          raisedBy: person.id,
          category: "removal",
          subjectType: "offer",
          subjectId: id,
          description: removal.reason ?? "Removed by staff",
          acknowledgeBy: now,
          resolveBy: now,
          acknowledgedAt: now,
          resolvedAt: now,
          decidedBy: removal.actorId,
          outcome: "upheld",
        })
        .returning(["id", "number"])
        .executeTakeFirstOrThrow();
      await trx
        .insertInto("complaintAppeal")
        .values({ complaintId: complaint.id, raisedBy: person.id, reason: body.reason, firstReviewer: removal.actorId })
        .execute();
      return { number: complaint.number };
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/complaints/:number/appeal-decision", async (request) => {
    staff(request, "reviewer");
    const { number } = numberParam.parse(request.params);
    const body = z
      .object({ outcome: z.enum(["kept", "changed"]), reason: z.string().trim().min(5).max(2000) })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("complaintAppeal")
        .innerJoin("complaint", "complaint.id", "complaintAppeal.complaintId")
        .where("complaint.number", "=", number)
        .where("complaintAppeal.decidedAt", "is", null)
        .select([
          "complaint.id",
          "complaint.category",
          "complaint.subjectId",
          "complaintAppeal.firstReviewer",
          "complaintAppeal.raisedBy",
        ])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      if (row.firstReviewer === person.id) throw new AppError("SECOND_PERSON");
      if (row.raisedBy === person.id) throw new AppError("NOT_ALLOWED");
      await trx
        .updateTable("complaintAppeal")
        .set({ outcome: body.outcome, reviewerId: person.id, decidedAt: now })
        .where("complaintId", "=", row.id)
        .execute();
      await trx
        .insertInto("complaintReply")
        .values({ complaintId: row.id, authorId: person.id, body: body.reason })
        .execute();
      if (row.category === "removal" && body.outcome === "changed" && row.subjectId) {
        // Back to a draft, so every check runs again before it is public.
        await trx
          .updateTable("offer")
          .set({ status: "draft", closedReason: null, updatedAt: now })
          .where("id", "=", row.subjectId)
          .where("status", "=", "removed")
          .execute();
      }
      await audit(trx, person.id, `appeal.${body.outcome}`, { type: "complaint", id: row.id }, body.reason, { number });
      await notify(trx, row.raisedBy, "complaints", "appeal_decided", `appeal:${row.id}`, { number });
      return { outcome: body.outcome };
    });
  });
}
