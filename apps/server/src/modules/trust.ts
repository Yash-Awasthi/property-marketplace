import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { audit } from "../audit.ts";
import { newToken, same, sha256 } from "../crypto.ts";
import { now, sql, type Trx } from "../db.ts";
import { AppError } from "../errors.ts";
import { change, idParam, limit, signedIn, staff } from "../http.ts";
import { notify } from "../notify.ts";
import { settings } from "../settings.ts";
import { ownOffer } from "./offers.ts";

const hours = settings.complaint;

/** Hours the law or our own promise allows, by what is reported. */
export const CATEGORIES = {
  intimate_content: hours.urgentHours,
  impersonation: hours.urgentHours,
  illegal_content: hours.takedownHours,
  fraud: hours.resolveDays * 24,
  fake_listing: hours.resolveDays * 24,
  already_sold: hours.resolveDays * 24,
  wrong_details: hours.resolveDays * 24,
  discrimination: hours.resolveDays * 24,
  harassment: hours.resolveDays * 24,
  copied_media: hours.resolveDays * 24,
  privacy: hours.resolveDays * 24,
  service: hours.resolveDays * 24,
  other: hours.resolveDays * 24,
} as const;
type Category = keyof typeof CATEGORIES;

const numberParam = z.object({ number: z.coerce.number().int().positive() });

/** The person a decision about this complaint would affect, apart from the reporter. */
async function affectedBy(trx: Trx, type: string, id: string | null): Promise<string | null> {
  if (!id) return null;
  if (type === "account") return id;
  if (type === "offer") {
    return (await trx.selectFrom("offer").where("id", "=", id).select("sellerId").executeTakeFirst())?.sellerId ?? null;
  }
  if (type === "media") {
    const row = await trx
      .selectFrom("media")
      .innerJoin("offer", "offer.id", "media.offerId")
      .where("media.id", "=", id)
      .select("offer.sellerId")
      .executeTakeFirst();
    return row?.sellerId ?? null;
  }
  return null;
}

export async function trust(app: FastifyInstance) {
  const { db } = app;

  app.post("/complaints", async (request, reply) => {
    const body = z
      .strictObject({
        category: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]),
        subjectType: z.enum(["property", "offer", "account", "message", "media", "service"]),
        subjectId: z.uuid().optional(),
        description: z.string().trim().min(5).max(5000),
      })
      .refine((value) => value.subjectType === "service" || value.subjectId, "Say what you are reporting")
      .parse(request.body);
    await limit(db, `complaint:${request.person?.id ?? request.ip}`, 20, 86_400);

    const resolveHours = CATEGORIES[body.category];
    // A visitor without an account keeps this code to follow the report.
    const code = newToken();
    const save = async (trx: Trx) => {
      // Row security shows a message only to its two members, so nobody can report a chat they are not in.
      const message =
        body.subjectType === "message"
          ? await trx
              .selectFrom("message")
              .where("id", "=", body.subjectId!)
              .select("conversationId")
              .executeTakeFirst()
          : undefined;
      if (body.subjectType === "message" && !message) throw new AppError("NOT_FOUND");
      const row = await trx
        .insertInto("complaint")
        .values({
          conversationId: message?.conversationId ?? null,
          raisedBy: request.person?.id ?? null,
          category: body.category,
          subjectType: body.subjectType,
          subjectId: body.subjectId ?? null,
          description: body.description,
          followHash: sha256(code),
          acknowledgeBy: sql`now() + make_interval(hours => ${Math.min(resolveHours, hours.acknowledgeHours)})`,
          resolveBy: sql`now() + make_interval(hours => ${resolveHours})`,
        })
        .returning(["number", "createdAt", "acknowledgeBy", "resolveBy"])
        .executeTakeFirstOrThrow();
      return { ...row, code };
    };
    const saved = request.person ? await change(request, save) : await db.transaction().execute(save);
    return reply.status(201).send(saved);
  });

  app.get("/me/complaints", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("complaint")
      .where("raisedBy", "=", person.id)
      .select([
        "number",
        "category",
        "subjectType",
        "createdAt",
        "resolveBy",
        "acknowledgedAt",
        "resolvedAt",
        "outcome",
      ])
      .orderBy("number", "desc")
      .limit(100)
      .execute();
    return { items };
  });

  async function findOwn(trx: Trx, request: FastifyRequest, number: number, code?: string) {
    const row = await trx.selectFrom("complaint").where("number", "=", number).selectAll().executeTakeFirst();
    const person = request.person;
    const reporter =
      row && ((person && row.raisedBy === person.id) || (code && row.followHash && same(sha256(code), row.followHash)));
    const affected =
      row && person && row.resolvedAt && (await affectedBy(trx, row.subjectType, row.subjectId)) === person.id;
    if (!row || !(reporter || affected)) throw new AppError("NOT_FOUND");
    return { row, reporter: Boolean(reporter) };
  }

  app.get("/complaints/:number", async (request) => {
    const { number } = numberParam.parse(request.params);
    const { code } = z.object({ code: z.string().max(60).optional() }).parse(request.query);
    await limit(db, `follow:${request.ip}`, 60, 3600);
    return db.transaction().execute(async (trx) => {
      const { row, reporter } = await findOwn(trx, request, number, code);
      const replies = reporter
        ? await trx
            .selectFrom("complaintReply")
            .where("complaintId", "=", row.id)
            .select(["body", "createdAt", sql<boolean>`author_id is distinct from ${row.raisedBy}`.as("fromStaff")])
            .orderBy("createdAt")
            .execute()
        : [];
      const appeal = await trx
        .selectFrom("complaintAppeal")
        .where("complaintId", "=", row.id)
        .select(["reason", "outcome", "createdAt", "decidedAt"])
        .executeTakeFirst();
      return {
        number: row.number,
        category: row.category,
        ...(reporter && { description: row.description }),
        createdAt: row.createdAt,
        acknowledgeBy: row.acknowledgeBy,
        acknowledgedAt: row.acknowledgedAt,
        resolveBy: row.resolveBy,
        resolvedAt: row.resolvedAt,
        outcome: row.outcome,
        replies,
        appeal: appeal ?? null,
        canAppeal: Boolean(row.resolvedAt && !appeal && request.person),
      };
    });
  });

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

  app.get("/staff/complaints/:number", async (request) => {
    staff(request, "reviewer", "support");
    const { number } = numberParam.parse(request.params);
    const row = await db.selectFrom("complaint").where("number", "=", number).selectAll().executeTakeFirst();
    if (!row) throw new AppError("NOT_FOUND");
    const { followHash: _, ...complaint } = row;
    const replies = await db
      .selectFrom("complaintReply")
      .where("complaintId", "=", row.id)
      .selectAll()
      .orderBy("createdAt")
      .execute();
    const appeal = await db
      .selectFrom("complaintAppeal")
      .where("complaintId", "=", row.id)
      .selectAll()
      .executeTakeFirst();
    // Many reports about one thing are shown, but never act by themselves.
    const { others } = await db
      .selectFrom("complaint")
      .where("subjectType", "=", row.subjectType)
      .where("subjectId", "=", row.subjectId)
      .where("id", "!=", row.id)
      .select(sql<number>`count(*)`.as("others"))
      .executeTakeFirstOrThrow();
    return { ...complaint, replies, appeal: appeal ?? null, otherReports: others };
  });

  const open = async (trx: Trx, number: number) => {
    const row = await trx
      .selectFrom("complaint")
      .where("number", "=", number)
      .selectAll()
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw new AppError("NOT_FOUND");
    if (row.resolvedAt) throw new AppError("WRONG_STEP");
    return row;
  };

  app.post("/staff/complaints/:number/reply", async (request, reply) => {
    staff(request, "reviewer", "support");
    const { number } = numberParam.parse(request.params);
    const body = z.object({ body: z.string().trim().min(1).max(5000) }).parse(request.body);
    await change(request, async (trx, person) => {
      const row = await open(trx, number);
      await trx
        .insertInto("complaintReply")
        .values({ complaintId: row.id, authorId: person.id, body: body.body })
        .execute();
      await trx
        .updateTable("complaint")
        .set({
          acknowledgedAt: sql`coalesce(acknowledged_at, now())`,
          assignedTo: sql`coalesce(assigned_to, ${person.id}::uuid)`,
        })
        .where("id", "=", row.id)
        .execute();
      if (row.raisedBy)
        await notify(trx, row.raisedBy, "complaints", "complaint_reply", `reply:${row.id}:${Date.now()}`, { number });
    });
    return reply.status(201).send({ number });
  });

  app.post("/staff/complaints/:number/decision", async (request) => {
    staff(request, "reviewer");
    const { number } = numberParam.parse(request.params);
    const body = z
      .object({ outcome: z.enum(["upheld", "not_upheld"]), reason: z.string().trim().min(5).max(2000) })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await open(trx, number);
      if (row.raisedBy === person.id || (await affectedBy(trx, row.subjectType, row.subjectId)) === person.id) {
        throw new AppError("NOT_ALLOWED");
      }
      await trx
        .insertInto("complaintReply")
        .values({ complaintId: row.id, authorId: person.id, body: body.reason })
        .execute();
      await trx
        .updateTable("complaint")
        .set({
          outcome: body.outcome,
          resolvedAt: now,
          decidedBy: person.id,
          acknowledgedAt: sql`coalesce(acknowledged_at, now())`,
        })
        .where("id", "=", row.id)
        .execute();
      await audit(trx, person.id, `complaint.${body.outcome}`, { type: "complaint", id: row.id }, body.reason, {
        number,
      });
      if (row.raisedBy)
        await notify(trx, row.raisedBy, "complaints", "complaint_decided", `decided:${row.id}`, { number });
      return { outcome: body.outcome };
    });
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
