import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, signedIn } from "../../http.ts";
import { announce } from "../../live.ts";
import { recordSecurity } from "../../security.ts";
import { forget } from "./shared.ts";

export function sessions(app: FastifyInstance) {
  const { db } = app;

  app.get("/auth/sessions", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("session")
      .where("accountId", "=", person.id)
      .where("revokedAt", "is", null)
      .where("expiresAt", ">", now)
      .select(["id", "device", "createdAt"])
      .orderBy("createdAt", "desc")
      .execute();
    return { items: rows.map((row) => ({ ...row, current: row.id === person.sessionId })) };
  });

  /** Every other device at once, for a lost phone. This one stays. */
  app.delete("/auth/sessions", async (request) =>
    change(request, async (trx, person) => {
      const ended = await trx
        .updateTable("session")
        .set({ revokedAt: now })
        .where("accountId", "=", person.id)
        .where("id", "!=", person.sessionId)
        .where("revokedAt", "is", null)
        .where("expiresAt", ">", now)
        .returning("id")
        .execute();
      for (const { id } of ended) await announce(trx, { type: "session.ended", session: id });
      if (ended.length) await recordSecurity(trx, request, "sign_out", person.id, { others: ended.length });
      return { ended: ended.length };
    }),
  );

  app.delete("/auth/sessions/:id", async (request, reply) => {
    const { id } = z.object({ id: z.union([z.uuid(), z.literal("current")]) }).parse(request.params);
    await change(request, async (trx, person) => {
      const target = id === "current" ? person.sessionId : id;
      const ended = await trx
        .updateTable("session")
        .set({ revokedAt: now })
        .where("id", "=", target)
        .where("accountId", "=", person.id)
        .returning("id")
        .executeTakeFirst();
      if (!ended) throw new AppError("NOT_FOUND");
      await announce(trx, { type: "session.ended", session: ended.id });
      await recordSecurity(trx, request, "sign_out", person.id, { session: ended.id });
    });
    if (id === "current") forget(reply);
    return reply.status(204).send();
  });
}
