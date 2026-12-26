import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { asAccount, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, type Person, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { recordSecurity } from "../../security.ts";
import { settings } from "../../settings.ts";
import { isAbout } from "../duties.ts";
import { refuseAboutReader } from "./shared.ts";

export function access(app: FastifyInstance) {
  const { db } = app;

  /** Opens one private chat or paper for a short time. The database refuses it unless an open case names it. */
  app.post("/staff/access", async (request, reply) => {
    staff(request, "reviewer");
    const body = z
      .object({
        subjectType: z.enum(["document", "conversation"]),
        subjectId: z.uuid(),
        complaint: z.int().positive().optional(),
        order: z.int().positive().optional(),
        reason: z.string().trim().min(10).max(500),
      })
      .parse(request.body);
    if (body.subjectType === "conversation" && !body.complaint && !body.order) {
      throw new AppError("BAD_REQUEST", {
        fields: { complaint: "Private chats open only for a named complaint" },
        problems: { complaint: { code: "complaint_needed" } },
      });
    }
    const saved = await change(request, async (trx, person) => {
      // Without a number the database looks for a waiting check of this paper.
      const complaint = body.complaint && (await complaintOf(trx, body.complaint));
      if (complaint) await refuseAboutReader(trx, complaint);
      const order = !complaint && body.order && (await orderFor(trx, person, body.order));
      const row = await trx
        .insertInto("staffAccess")
        .values({
          staffId: person.id,
          subjectType: body.subjectType,
          subjectId: body.subjectId,
          complaintId: complaint || null,
          legalOrderId: order || null,
          reason: body.reason,
          expiresAt: sql`now() + make_interval(mins => ${settings.staffAccess.minutes})`,
        })
        .returning(["expiresAt", "complaintId", "legalOrderId", "verificationId", "authorityId", "offerPaperId"])
        .executeTakeFirstOrThrow()
        .catch((error: { constraint?: string }) => {
          throw error.constraint === "staff_access_case" ? new AppError("CASE_NEEDED") : error;
        });
      const { expiresAt, ...cases } = row;
      await audit(trx, person.id, "access.open", { type: body.subjectType, id: body.subjectId }, body.reason, {
        complaint: body.complaint,
        order: body.order,
        case: Object.values(cases).find(Boolean),
      });
      await watchBursts(trx, request, person.id);
      return { expiresAt };
    });
    return reply.status(201).send(saved);
  });

  app.get("/staff/conversations/:id/messages", async (request) => {
    const person = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    return asAccount(db, person.id, async (trx) => {
      const items = await trx
        .selectFrom("message")
        .where("conversationId", "=", id)
        .select(["sequence", "senderId", "kind", "body", "warning", "sentAt"])
        .orderBy("sequence", "desc")
        .limit(200)
        .execute();
      if (!items.length) throw new AppError("NOT_FOUND");
      return { items: items.reverse() };
    });
  });
}

async function complaintOf(trx: Trx, number: number): Promise<string> {
  const row = await trx.selectFrom("complaint").where("number", "=", number).select("id").executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  return row.id;
}

async function orderFor(trx: Trx, person: Person, number: number): Promise<string> {
  const row = await trx
    .selectFrom("legalOrder")
    .where("number", "=", number)
    .select(["id", "subjectType", "subjectId"])
    .executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  if (await isAbout(trx, person, row)) throw new AppError("NOT_ALLOWED");
  return row.id;
}

const warnedLately = bySystem(async (trx: Trx, staffId: string): Promise<boolean> => {
  const { rows } = await sql`select 1 from security_event where kind = 'many_openings' and account_id = ${staffId}
    and recorded_at > now() - interval '1 hour' limit 1`.execute(trx);
  return rows.length > 0;
});

/** Somebody who opens very many private things in an hour is looked at by the administrators. */
async function watchBursts(trx: Trx, request: FastifyRequest, staffId: string) {
  const { opened } = await trx
    .selectFrom("staffAccess")
    .where("staffId", "=", staffId)
    .where("createdAt", ">", sql<Date>`now() - interval '1 hour'`)
    .select(sql<number>`count(*)::int`.as("opened"))
    .executeTakeFirstOrThrow();
  if (opened <= settings.staffAccess.alarmPerHour || (await warnedLately(trx, staffId))) return;
  await recordSecurity(trx, request, "many_openings", staffId, { opened });
  const administrators = await trx
    .selectFrom("accountRole")
    .where("role", "=", "admin")
    .where("accountId", "!=", staffId)
    .select("accountId")
    .execute();
  const hour = new Date().toISOString().slice(0, 13);
  for (const { accountId } of administrators) {
    await notify(trx, accountId, "security", "many_openings", `openings:${staffId}:${hour}`);
  }
}
