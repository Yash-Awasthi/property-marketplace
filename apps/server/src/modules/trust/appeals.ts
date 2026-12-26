import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn, staff } from "../../http.ts";
import { addressOf, limit } from "../../limits.ts";
import { notify } from "../../notify.ts";
import { lift } from "../../standing.ts";
import type { AfterCommit } from "../../take-down.ts";
import { ownOffer } from "../offers.ts";
import { askSecondPerson, refuseClaimed, undoDecision, wasUndone } from "../staff.ts";
import { APPEALS, findOwn, numberParam, refuseOwnReport } from "./shared.ts";

export function appeals(app: FastifyInstance) {
  /** Whoever made a report without an account asks with its code. */
  app.post("/complaints/:number/appeal", async (request, reply) => {
    const { number } = numberParam.parse(request.params);
    const body = z
      .object({ reason: z.string().trim().min(10).max(2000), code: z.string().max(60).optional() })
      .parse(request.body);
    if (!body.code) signedIn(request);
    await limit(app.db, `follow:${addressOf(request)}`, 60, 3600);
    const save = async (trx: Trx) => {
      const { row, against } = await findOwn(trx, request, number, body.code);
      if (!row.resolvedAt || !row.decidedBy || APPEALS.includes(row.category)) throw new AppError("WRONG_STEP");
      if (!against) throw new AppError("NOT_ALLOWED");
      const raisedBy = request.person?.id ?? null;
      const saved = await trx
        .insertInto("complaintAppeal")
        .values({ complaintId: row.id, raisedBy, reason: body.reason, firstReviewer: row.decidedBy })
        .onConflict((conflict) => conflict.doNothing())
        .returning("complaintId")
        .executeTakeFirst();
      if (!saved) throw new AppError("WRONG_STEP");
    };
    if (request.person) await change(request, save);
    else await asSystem(() => app.db.transaction().execute(save));
    return reply.status(201).send({ number });
  });

  /** A removed seller has no complaint to appeal, so one is opened with the first decision in it. */
  app.post("/offers/:id/appeal", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(10).max(2000) }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const offer = await ownOffer(trx, person, id);
      const removal = await asSystem(() =>
        trx
          .selectFrom("auditEvent")
          .where("subjectType", "=", "offer")
          .where("subjectId", "=", id)
          .where("action", "=", "offer.remove")
          .orderBy("id", "desc")
          .select(["actorId", "reason", "recordedAt", "details"])
          .executeTakeFirst(),
      );
      if (offer.status !== "removed" || !removal?.actorId) throw new AppError("WRONG_STEP");
      return openAppeal(trx, {
        by: person.id,
        category: "removal",
        type: "offer",
        id,
        // What staff wrote about an order is not for the seller, who may not even learn that there is one.
        decision: { ...removal, actorId: removal.actorId, reason: orderIn(removal.details) ? null : removal.reason },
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

  app.post("/staff/complaints/:number/appeal-decision", async (request) => {
    staff(request, "reviewer");
    const { number } = numberParam.parse(request.params);
    const body = z
      .object({ outcome: z.enum(["kept", "changed"]), reason: z.string().trim().min(5).max(2000) })
      .parse(request.body);
    let files: AfterCommit | null = null;
    const answer = await change(request, async (trx, person) => {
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
          "complaint.aboutDecision",
          "complaint.conversationId",
          "complaint.raisedBy as reporterId",
          "complaintAppeal.firstReviewer",
          "complaintAppeal.raisedBy",
        ])
        // Of two reviewers who answer at once, the second finds it decided.
        .forUpdate("complaintAppeal")
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseClaimed(trx, person, "appeals", row.id);
      if (row.firstReviewer === person.id) throw new AppError("SECOND_PERSON");
      if (row.raisedBy === person.id) throw new AppError("NOT_ALLOWED");
      await refuseOwnReport(trx, person, { ...row, raisedBy: row.reporterId });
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
      let undone: boolean | undefined;
      if (body.outcome === "changed" && row.category === "removal" && row.subjectId) {
        await bringBack(trx, row.subjectId);
      } else if (body.outcome === "changed" && row.category === "account") {
        approvalId = await undoStanding(trx, person.id, row.raisedBy!, body.reason);
      } else if (body.outcome === "changed" && row.aboutDecision && row.subjectId) {
        files = await undoDecision(trx, person, row.aboutDecision, row.subjectId, body.reason);
        undone = await wasUndone(trx, row.id);
      }
      await audit(trx, person.id, `appeal.${body.outcome}`, { type: "complaint", id: row.id }, body.reason, { number });
      if (row.raisedBy) await notify(trx, row.raisedBy, "complaints", "appeal_decided", `appeal:${row.id}`, { number });
      return { outcome: body.outcome, undone, ...(approvalId && { approvalId }) };
    });
    await (files as AfterCommit | null)?.();
    return answer;
  });
}

const lastStanding = (trx: Trx, accountId: string) =>
  asSystem(() =>
    trx
      .selectFrom("auditEvent")
      .where("subjectType", "=", "account")
      .where("subjectId", "=", accountId)
      .where("action", "in", ["account.suspend", "account.restrict"])
      .orderBy("id", "desc")
      .select(["actorId", "reason", "recordedAt"])
      .executeTakeFirst(),
  );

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

const orderIn = (details: unknown) => (details as { orderId?: string } | null)?.orderId;

/**
 * What an order removed stays away, whatever an appeal says. The records of the removal are asked too, because
 * an offer can have moved to another property since.
 */
async function refuseOrdered(trx: Trx, offerId: string, propertyId: string) {
  const removals = await trx
    .selectFrom("auditEvent")
    .where("subjectType", "=", "offer")
    .where("subjectId", "=", offerId)
    .where("action", "=", "offer.remove")
    .select("details")
    .execute();
  const order = await trx
    .selectFrom("legalOrder")
    .where("subjectId", "in", [offerId, propertyId])
    .where("action", "=", "removed")
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (order || removals.some(({ details }) => orderIn(details))) throw new AppError("WRONG_STEP");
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
  await asSystem(() => refuseOrdered(trx, offerId, offer.propertyId));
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
  const asked = await askSecondPerson(trx, { id: by }, "account.restore", "account", accountId, why);
  return asked.id;
}
