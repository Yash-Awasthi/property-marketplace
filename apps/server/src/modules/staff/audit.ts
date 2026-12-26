import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { idParam, staff } from "../../http.ts";

export function auditLog(app: FastifyInstance) {
  const { db } = app;

  // Money records are private, so each look at them leaves a row, as the other private reads do.
  app.addHook("preSerialization", async (request, reply, payload) => {
    const paid = request.routeOptions.url?.endsWith("/staff/accounts/:id/payments");
    if (request.method === "GET" && paid && reply.statusCode === 200) {
      const { id } = idParam.parse(request.params);
      await db
        .transaction()
        .execute((trx) => audit(trx, request.person!.id, "payment.read", { type: "account", id }, null));
    }
    return payload;
  });

  app.get("/staff/audit", async (request) => {
    const person = staff(request, "admin");
    const query = z
      .object({
        actor: z.uuid(),
        subject: z.uuid(),
        action: z.string().max(60),
        from: z.iso.date(),
        to: z.iso.date(),
        before: z.coerce.number().int().positive(),
      })
      .partial()
      .parse(request.query);
    const items = await db
      .selectFrom("auditEvent")
      .leftJoin("account", "account.id", "auditEvent.actorId")
      // A hold on the reader would tell them of the order behind it.
      .where((eb) =>
        eb.not(eb.and([eb("auditEvent.action", "like", "hold.%"), eb("auditEvent.subjectId", "=", person.id)])),
      )
      .$if(query.actor !== undefined, (q) => q.where("auditEvent.actorId", "=", query.actor!))
      .$if(query.subject !== undefined, (q) => q.where("auditEvent.subjectId", "=", query.subject!))
      .$if(query.action !== undefined, (q) =>
        q.where("auditEvent.action", "like", `${query.action!.replace(/[%_\\]/g, "\\$&")}%`),
      )
      .$if(query.from !== undefined, (q) =>
        q.where("auditEvent.recordedAt", ">=", new Date(`${query.from}T00:00:00+05:30`)),
      )
      .$if(query.to !== undefined, (q) =>
        q.where("auditEvent.recordedAt", "<", new Date(new Date(`${query.to}T00:00:00+05:30`).getTime() + 86_400_000)),
      )
      .$if(query.before !== undefined, (q) => q.where("auditEvent.id", "<", query.before!))
      .select([
        "auditEvent.id",
        "auditEvent.action",
        "auditEvent.subjectType",
        "auditEvent.subjectId",
        "auditEvent.reason",
        "auditEvent.details",
        "auditEvent.recordedAt",
        "account.displayName as actor",
      ])
      .orderBy("auditEvent.id", "desc")
      .limit(50)
      .execute();
    return { items };
  });
}
