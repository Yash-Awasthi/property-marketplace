import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { newToken, sha256 } from "../../crypto.ts";
import { now, sql, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, limit, type Person, signedIn, staff } from "../../http.ts";
import { addressOf } from "../../limits.ts";
import { notify } from "../../notify.ts";
import { pictureChanged } from "../../public-change.ts";
import { lockSubject, regroup } from "../../report-groups.ts";
import { settings } from "../../settings.ts";
import { restrictForWarnings } from "../../standing.ts";
import { loseTrust } from "../../trust.ts";
import { refuseAboutReader, refuseClaimed, wasUndone } from "../staff.ts";
import { APPEALS, findOwn, numberParam } from "./shared.ts";

const hours = settings.complaint;
const usualHours = hours.resolveDays * 24;

/** Hours the law or our own promise allows, by what is reported. */
export const CATEGORIES = {
  intimate_content: hours.urgentHours,
  impersonation: hours.urgentHours,
  illegal_content: hours.takedownHours,
  fraud: usualHours,
  /** An account of a person under 18. A reviewer closes it, and nothing is asked of the child. */
  under_age: hours.urgentHours,
  fake_listing: usualHours,
  false_photo: usualHours,
  already_sold: usualHours,
  wrong_details: usualHours,
  discrimination: usualHours,
  harassment: usualHours,
  copied_media: usualHours,
  privacy: usualHours,
  service: usualHours,
  other: usualHours,
} as const;
type Category = keyof typeof CATEGORIES;

const isUrgent = (category: string) => CATEGORIES[category as Category] === hours.urgentHours;

/** The grievance officer is named to the public by law. Other staff stay unnamed. */
const officer = env.GRIEVANCE_OFFICER || null;

function inCharge(row: { category: string; urgentLoweredBy?: string | null }) {
  const appeal = APPEALS.includes(row.category);
  const urgent = isUrgent(row.category) && !row.urgentLoweredBy;
  return { desk: appeal ? "appeals" : urgent ? "urgent" : "complaints", officer };
}

/** Reports in a day. An address is shared by many in a mobile network. */
const PER_DAY = { person: 20, visitorAddress: 20, sharedAddress: 60, subject: 30 };
const MOST_FILES = 20;

const filesOf = (trx: Trx, complaintId: string) =>
  trx
    .selectFrom("complaintFile")
    .where("complaintId", "=", complaintId)
    .select(["documentId", "createdAt"])
    .orderBy("createdAt")
    .execute();

/** The report, held for a decision, unless a colleague has claimed it. */
async function openCase(trx: Trx, person: Person, number: number) {
  const found = await trx
    .selectFrom("complaint")
    .where("number", "=", number)
    .select(["id", "subjectId"])
    .executeTakeFirst();
  if (!found) throw new AppError("NOT_FOUND");
  await refuseAboutReader(trx, found.id);
  await lockSubject(trx, found.subjectId);
  const row = await trx
    .selectFrom("complaint")
    .where("number", "=", number)
    .selectAll()
    .forUpdate()
    .executeTakeFirstOrThrow();
  if (row.resolvedAt) throw new AppError("WRONG_STEP");
  await refuseClaimed(trx, person, "complaints", row.id);
  return row;
}

/** Also the other open reports that say the same about the same thing, if staff ask for that. */
async function withSame(trx: Trx, person: Person, row: Awaited<ReturnType<typeof openCase>>, all: boolean) {
  if (!all || !row.subjectId) return [row];
  const same = await trx
    .selectFrom("complaint")
    .where("subjectType", "=", row.subjectType)
    .where("subjectId", "=", row.subjectId)
    .where("category", "=", row.category)
    .where("resolvedAt", "is", null)
    .where("id", "!=", row.id)
    .where((eb) => eb.or([eb("raisedBy", "is", null), eb("raisedBy", "!=", person.id)]))
    .selectAll()
    .forUpdate()
    .execute();
  for (const other of same) await refuseClaimed(trx, person, "complaints", other.id);
  return [row, ...same];
}

export function complaints(app: FastifyInstance) {
  const { db } = app;

  async function limitReports(request: FastifyRequest, category: string, subjectId?: string) {
    const person = request.person;
    if (person) await limit(db, `complaint:${person.id}`, PER_DAY.person, 86_400);
    const address = person ? PER_DAY.sharedAddress : PER_DAY.visitorAddress;
    await limit(db, `complaint:${addressOf(request)}`, address, 86_400);
    // By category, so that a flood of one kind does not shut out another.
    if (subjectId) await limit(db, `complaint:about:${subjectId}:${category}`, PER_DAY.subject, 86_400);
  }

  app.post("/complaints", async (request, reply) => {
    const body = z
      .strictObject({
        category: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]),
        subjectType: z.enum([
          "property",
          "offer",
          "account",
          "message",
          "media",
          "review",
          "locality_review",
          "business",
          "service",
        ]),
        subjectId: z.uuid().optional(),
        description: z.string().trim().min(5).max(5000),
      })
      .refine((value) => value.subjectType === "service" || value.subjectId, "Say what you are reporting")
      .parse(request.body);
    // Only the two in a chat see a message, so a report about one has to say who asks.
    if (body.subjectType === "message") signedIn(request);
    await limitReports(request, body.category, body.subjectId);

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
      await lockSubject(trx, body.subjectId ?? null);
      const row = await asSystem(() =>
        trx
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
            // The confirmation goes out with the report itself.
            acknowledgedAt: now,
          })
          .returning(["id", "number", "createdAt", "acknowledgeBy", "acknowledgedAt", "resolveBy"])
          .executeTakeFirstOrThrow(),
      );
      await regroup(trx, body.subjectType, body.subjectId ?? null);
      if (body.subjectType === "media") await pictureChanged(trx, body.subjectId!);
      const { id, ...made } = row;
      if (request.person)
        await notify(trx, request.person.id, "complaints", "complaint_received", `received:${id}`, {
          number: made.number,
        });
      return { ...made, ...body, ...inCharge(body), code };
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

  app.get("/complaints/:number", async (request) => {
    const { number } = numberParam.parse(request.params);
    const { code } = z.object({ code: z.string().max(60).optional() }).parse(request.query);
    await limit(db, `follow:${addressOf(request)}`, 60, 3600);
    // The number alone proves nothing: findOwn refuses whoever is neither the reporter nor affected.
    return asSystem(() =>
      db.transaction().execute(async (trx) => {
        const { row, reporter, against } = await findOwn(trx, request, number, code);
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
          .select(["raisedBy", "reason", "outcome", "createdAt", "decidedAt"])
          .executeTakeFirst();
        // The words of an appeal are for whoever wrote it. The other side learns only that there was one.
        const wrote =
          appeal &&
          ((request.person && appeal.raisedBy === request.person.id) || (reporter && appeal.raisedBy === row.raisedBy));
        return {
          number: row.number,
          category: row.category,
          ...(reporter && {
            description: row.description,
            subjectType: row.subjectType,
            subjectId: row.subjectId,
            files: await filesOf(trx, row.id),
          }),
          ...inCharge(row),
          createdAt: row.createdAt,
          acknowledgeBy: row.acknowledgeBy,
          acknowledgedAt: row.acknowledgedAt,
          resolveBy: row.resolveBy,
          resolvedAt: row.resolvedAt,
          outcome: row.outcome,
          aboutDecision: row.aboutDecision,
          ...(row.aboutDecision && appeal?.outcome === "changed" && { undone: await wasUndone(trx, row.id) }),
          replies,
          appeal: appeal
            ? {
                ...(wrote && { reason: appeal.reason }),
                outcome: appeal.outcome,
                createdAt: appeal.createdAt,
                decidedAt: appeal.decidedAt,
              }
            : null,
          canAdd: reporter && !row.resolvedAt,
          canAppeal: Boolean(against && row.resolvedAt && !appeal && !APPEALS.includes(row.category)),
        };
      }),
    );
  });

  /** The reporter adds words or files until the decision. Files need the account that made the report. */
  app.post("/complaints/:number/additions", { config: { who: "anyone" } }, async (request, reply) => {
    const { number } = numberParam.parse(request.params);
    const body = z
      .strictObject({
        code: z.string().max(60).optional(),
        body: z.string().trim().min(1).max(5000).optional(),
        documentIds: z.array(z.uuid()).min(1).max(5).optional(),
      })
      .refine((value) => value.body || value.documentIds, "Add text or a file")
      .parse(request.body);
    if (body.documentIds) signedIn(request);
    await limit(db, `follow:${addressOf(request)}`, 60, 3600);

    const save = async (trx: Trx) => {
      const { row, reporter } = await findOwn(trx, request, number, body.code);
      if (!reporter) throw new AppError("NOT_FOUND");
      // The code proves a report made signed out. The row rules know only the account that made one.
      const own = request.person && row.raisedBy === request.person.id;
      return own ? add(trx, request, row, body) : asSystem(() => add(trx, request, row, body));
    };
    const saved = request.person ? await change(request, save) : await db.transaction().execute(save);
    return reply.status(201).send(saved);
  });

  async function add(
    trx: Trx,
    request: FastifyRequest,
    row: Awaited<ReturnType<typeof findOwn>>["row"],
    body: { body?: string | undefined; documentIds?: string[] | undefined },
  ) {
    await lockSubject(trx, row.subjectId);
    const { resolvedAt } = await trx
      .selectFrom("complaint")
      .where("id", "=", row.id)
      .select("resolvedAt")
      .forUpdate()
      .executeTakeFirstOrThrow();
    if (resolvedAt) throw new AppError("WRONG_STEP");
    await limit(trx, `addition:${row.id}`, 20, 86_400);
    if (body.body) {
      await trx
        .insertInto("complaintReply")
        .values({ complaintId: row.id, authorId: row.raisedBy, body: body.body })
        .execute();
    }
    if (body.documentIds) await addFiles(trx, request.person!, row, [...new Set(body.documentIds)]);
    return { number: row.number };
  }

  async function addFiles(trx: Trx, person: Person, row: { id: string; raisedBy: string | null }, ids: string[]) {
    if (row.raisedBy !== person.id) throw new AppError("NOT_ALLOWED");
    const own = await trx
      .selectFrom("document")
      .where("id", "in", ids)
      .where("accountId", "=", person.id)
      .where("state", "in", ["checking", "ready"])
      .select("id")
      .execute();
    if (own.length !== ids.length) throw new AppError("NOT_FOUND");
    await trx
      .insertInto("complaintFile")
      .values(ids.map((documentId) => ({ complaintId: row.id, documentId })))
      .onConflict((conflict) => conflict.doNothing())
      .execute();
    if ((await filesOf(trx, row.id)).length > MOST_FILES) {
      throw new AppError("BAD_REQUEST", {
        fields: { documentIds: `At most ${MOST_FILES} files` },
        problems: { documentIds: { code: "too_many", values: { most: MOST_FILES } } },
      });
    }
  }

  app.get("/staff/complaints/:number", async (request) => {
    staff(request, "reviewer", "support");
    const { number } = numberParam.parse(request.params);
    const row = await db.selectFrom("complaint").where("number", "=", number).selectAll().executeTakeFirst();
    if (!row) throw new AppError("NOT_FOUND");
    await refuseAboutReader(db, row.id);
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
    const about = db
      .selectFrom("complaint")
      .where("subjectType", "=", row.subjectType)
      .where("subjectId", "=", row.subjectId)
      .where("id", "!=", row.id);
    const { others } = await about.select(sql<number>`count(*)`.as("others")).executeTakeFirstOrThrow();
    const group = await about
      .where("resolvedAt", "is", null)
      .select(["number", "category", "description", "createdAt", "resolveBy"])
      .orderBy("resolveBy")
      .orderBy("number")
      .limit(200)
      .execute();
    const files = await db.transaction().execute((trx) => filesOf(trx, row.id));
    return {
      ...complaint,
      ...inCharge(row),
      replies,
      files,
      appeal: appeal ?? null,
      otherReports: others,
      group,
    };
  });

  app.post("/staff/complaints/:number/reply", async (request, reply) => {
    staff(request, "reviewer", "support");
    const { number } = numberParam.parse(request.params);
    const body = z.object({ body: z.string().trim().min(1).max(5000) }).parse(request.body);
    await change(request, async (trx, person) => {
      const row = await openCase(trx, person, number);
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

  /** A wrong urgent mark gets the usual time instead. */
  app.post("/staff/complaints/:number/lower", async (request) => {
    staff(request, "reviewer");
    const { number } = numberParam.parse(request.params);
    const body = z
      .object({ reason: z.string().trim().min(5).max(2000), withGroup: z.boolean().default(false) })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await openCase(trx, person, number);
      if (!isUrgent(row.category) || row.urgentLoweredBy) throw new AppError("WRONG_STEP");
      if (row.raisedBy === person.id) throw new AppError("NOT_ALLOWED");
      const cases = (await withSame(trx, person, row, body.withGroup)).filter((found) => !found.urgentLoweredBy);
      for (const found of cases) {
        await trx
          .updateTable("complaint")
          .set({
            urgentLoweredBy: person.id,
            urgentLoweredReason: body.reason,
            resolveBy: sql<Date>`created_at + make_interval(hours => ${usualHours})`,
            escalatedAt: null,
          })
          .where("id", "=", found.id)
          .execute();
        await audit(trx, person.id, "complaint.lower", { type: "complaint", id: found.id }, body.reason, {
          number: found.number,
        });
      }
      await regroup(trx, row.subjectType, row.subjectId);
      return { numbers: cases.map((found) => found.number) };
    });
  });

  app.post("/staff/complaints/:number/decision", async (request) => {
    staff(request, "reviewer");
    const { number } = numberParam.parse(request.params);
    const body = z
      .object({
        outcome: z.enum(["upheld", "not_upheld"]),
        reason: z.string().trim().min(5).max(2000),
        withGroup: z.boolean().default(false),
      })
      .parse(request.body);
    const decided = await change(request, async (trx, person) => {
      const row = await openCase(trx, person, number);
      if (row.raisedBy === person.id) throw new AppError("NOT_ALLOWED");
      const cases = await withSame(trx, person, row, body.withGroup);
      for (const found of cases) {
        await trx
          .insertInto("complaintReply")
          .values({ complaintId: found.id, authorId: person.id, body: body.reason })
          .execute();
        await trx
          .updateTable("complaint")
          .set({
            outcome: body.outcome,
            resolvedAt: now,
            decidedBy: person.id,
            acknowledgedAt: sql`coalesce(acknowledged_at, now())`,
          })
          .where("id", "=", found.id)
          .execute();
        await audit(trx, person.id, `complaint.${body.outcome}`, { type: "complaint", id: found.id }, body.reason, {
          number: found.number,
        });
        if (found.raisedBy)
          await notify(trx, found.raisedBy, "complaints", "complaint_decided", `decided:${found.id}`, {
            number: found.number,
          });
      }
      if (body.outcome === "upheld") await loseTrust(trx, row);
      await regroup(trx, row.subjectType, row.subjectId);
      if (row.subjectType === "media") await pictureChanged(trx, row.subjectId!);
      return { outcome: body.outcome, numbers: cases.map((found) => found.number) };
    });
    // After the commit, and before the answer, so the reviewer finds the result.
    await restrictForWarnings(db, number).catch((error) =>
      request.log.error({ err: error }, "automatic restriction failed"),
    );
    return decided;
  });
}
