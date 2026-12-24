import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { asAccount, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";

export function access(app: FastifyInstance) {
  const { db } = app;

  app.post("/staff/access", async (request, reply) => {
    staff(request, "reviewer");
    const body = z
      .object({
        subjectType: z.enum(["document", "conversation"]),
        subjectId: z.uuid(),
        complaint: z.int().positive().optional(),
        reason: z.string().trim().min(10).max(500),
      })
      .parse(request.body);
    if (body.subjectType === "conversation" && !body.complaint) {
      throw new AppError("BAD_REQUEST", { fields: { complaint: "Private chats open only for a named complaint" } });
    }
    const saved = await change(request, async (trx, person) => {
      const complaint = body.complaint
        ? await trx.selectFrom("complaint").where("number", "=", body.complaint).select("id").executeTakeFirst()
        : undefined;
      if (body.complaint && !complaint) throw new AppError("NOT_FOUND");
      const row = await trx
        .insertInto("staffAccess")
        .values({
          staffId: person.id,
          subjectType: body.subjectType,
          subjectId: body.subjectId,
          complaintId: complaint?.id ?? null,
          reason: body.reason,
          expiresAt: sql`now() + interval '1 hour'`,
        })
        .returning("expiresAt")
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "access.open", { type: body.subjectType, id: body.subjectId }, body.reason, {
        complaint: body.complaint,
      });
      return row;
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
