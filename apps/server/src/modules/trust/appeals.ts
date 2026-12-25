import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { lift, restrictForWarnings } from "../../standing.ts";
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
      return openAppeal(trx, {
        by: person.id,
        category: "removal",
        type: "offer",
        id,
        decision: { ...removal, actorId: removal.actorId },
        reason: body.reason,
      });
    });
    return reply.status(201).send(saved);
  });

  /** Against a ban or a restriction of the account itself. */
  app.post("/me/appeal", { config: { who: "appeal" } }, async (request, reply) => {
    const body = z.object({ reason: z.string().trim().min(10).max(2000) }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const account = await trx.selectFrom("account").where("id", "=", person.id).select("status").executeTakeFirst();
      const decision = await lastStanding(trx, person.id);
      const held = account?.status === "restricted" || account?.status === "suspended";
      if (!held || !decision?.actorId) throw new AppError("WRONG_STEP");
      return openAppeal(trx, {
        by: person.id,
        category: "account",
        type: "account",
        id: person.id,
        decision: { ...decision, actorId: decision.actorId },
        reason: body.reason,
      });
    });
    return reply.status(201).send(saved);
  });

  // After the answer of the decision is ready and before it goes out, so the reviewer finds the result.
  app.addHook("onSend", async (request, reply, payload) => {
    if (request.routeOptions.url?.endsWith("/staff/complaints/:number/decision") && reply.statusCode === 200) {
      const { number } = numberParam.parse(request.params);
      await restrictForWarnings(app.db, number).catch((error) =>
        request.log.error({ err: error }, "automatic restriction failed"),
      );
    }
    return payload;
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
          "complaint.subjectType",
          "complaint.subjectId",
          "complaintAppeal.firstReviewer",
          "complaintAppeal.raisedBy",
        ])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      if (row.firstReviewer === person.id) throw new AppError("SECOND_PERSON");
      if (row.raisedBy === person.id) throw new AppError("NOT_ALLOWED");
      // Whoever approved a ban has decided it too.
      const approved = await trx
        .selectFrom("auditEvent")
        .where("subjectType", "=", row.subjectType)
        .where("subjectId", "=", row.subjectId)
        .where("action", "in", ["account.suspend", "account.restrict", "offer.remove"])
        .orderBy("id", "desc")
        .select("details")
        .executeTakeFirst();
      if ((approved?.details as { approvedBy?: string } | undefined)?.approvedBy === person.id) {
        throw new AppError("SECOND_PERSON");
      }
      await trx
        .updateTable("complaintAppeal")
        .set({ outcome: body.outcome, reviewerId: person.id, decidedAt: now })
        .where("complaintId", "=", row.id)
        .execute();
      await trx
        .insertInto("complaintReply")
        .values({ complaintId: row.id, authorId: person.id, body: body.reason })
        .execute();
      let approvalId: string | undefined;
      if (body.outcome === "changed" && row.category === "removal" && row.subjectId) {
        await bringBack(trx, row.subjectId);
      } else if (body.outcome === "changed" && row.category === "account") {
        approvalId = await undoStanding(trx, person.id, row.raisedBy, body.reason);
      }
      await audit(trx, person.id, `appeal.${body.outcome}`, { type: "complaint", id: row.id }, body.reason, { number });
      await notify(trx, row.raisedBy, "complaints", "appeal_decided", `appeal:${row.id}`, { number });
      return { outcome: body.outcome, ...(approvalId && { approvalId }) };
    });
  });
}

const lastStanding = (trx: Trx, accountId: string) =>
  trx
    .selectFrom("auditEvent")
    .where("subjectType", "=", "account")
    .where("subjectId", "=", accountId)
    .where("action", "in", ["account.suspend", "account.restrict"])
    .orderBy("id", "desc")
    .select(["actorId", "reason", "recordedAt"])
    .executeTakeFirst();

/** A decision has no report to appeal, so one is opened with the decision in it. Once for each decision. */
async function openAppeal(
  trx: Trx,
  appeal: {
    by: string;
    category: "removal" | "account";
    type: "offer" | "account";
    id: string;
    decision: { actorId: string; reason: string | null; recordedAt: Date | string };
    reason: string;
  },
) {
  const { by, category, type, id, decision } = appeal;
  await sql`select pg_advisory_xact_lock(hashtext(${id}))`.execute(trx);
  const earlier = await trx
    .selectFrom("complaint")
    .innerJoin("complaintAppeal", "complaintAppeal.complaintId", "complaint.id")
    .where("complaint.subjectId", "=", id)
    .where("complaint.category", "=", category)
    .where("complaint.createdAt", ">=", new Date(decision.recordedAt))
    .select("complaint.id")
    .executeTakeFirst();
  if (earlier) throw new AppError("WRONG_STEP");
  const complaint = await trx
    .insertInto("complaint")
    .values({
      raisedBy: by,
      category,
      subjectType: type,
      subjectId: id,
      description: decision.reason ?? "Decided by staff",
      acknowledgeBy: now,
      resolveBy: now,
      acknowledgedAt: now,
      resolvedAt: now,
      decidedBy: decision.actorId,
      outcome: "upheld",
    })
    .returning(["id", "number"])
    .executeTakeFirstOrThrow();
  await trx
    .insertInto("complaintAppeal")
    .values({ complaintId: complaint.id, raisedBy: by, reason: appeal.reason, firstReviewer: decision.actorId })
    .execute();
  return { number: complaint.number };
}

/** A removed offer goes back to a draft, so every check runs again before it is public. */
async function bringBack(trx: Trx, offerId: string) {
  const offer = await trx
    .selectFrom("offer")
    .where("id", "=", offerId)
    .where("status", "=", "removed")
    .select(["propertyId", "sellerId", "intent"])
    .forUpdate()
    .executeTakeFirst();
  if (!offer) return;
  const other = await trx
    .selectFrom("offer")
    .where("propertyId", "=", offer.propertyId)
    .where("sellerId", "=", offer.sellerId)
    .where("intent", "=", offer.intent)
    .where("status", "in", ["draft", "checking", "live", "paused"])
    .select("id")
    .executeTakeFirst();
  if (other) throw new AppError("OFFER_EXISTS");
  await trx
    .updateTable("offer")
    .set({ status: "draft", closedReason: null, updatedAt: now })
    .where("id", "=", offerId)
    .execute();
}

/**
 * One reviewer may lift a restriction. The end of a ban is only proposed here,
 * and an administrator approves it. Returns the id of that request.
 */
async function undoStanding(trx: Trx, by: string, accountId: string, why: string) {
  const account = await trx
    .selectFrom("account")
    .where("id", "=", accountId)
    .select("status")
    .forUpdate()
    .executeTakeFirst();
  if (account?.status === "restricted") await lift(trx, accountId, { actor: by, reason: why });
  if (account?.status !== "suspended") return undefined;
  const asked = await trx
    .insertInto("staffApproval")
    .values({ action: "account.restore", subjectType: "account", subjectId: accountId, requestedBy: by, reason: why })
    .returning("id")
    .executeTakeFirstOrThrow();
  return asked.id;
}
