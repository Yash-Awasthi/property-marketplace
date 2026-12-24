import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import { filters } from "./filters.ts";

export function searches(app: FastifyInstance) {
  const { db } = app;

  const chosen = z
    .record(z.string(), z.string().max(4000))
    .refine((value) => filters.safeParse(value).success, "Unknown filter");
  const searchBody = z.object({
    name: z.string().trim().min(1).max(80),
    filters: chosen,
    frequency: z.enum(["instant", "daily", "weekly", "off"]).default("daily"),
  });

  app.get("/me/searches", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("savedSearch")
      .where("accountId", "=", person.id)
      .select(["id", "name", "filters", "frequency", "createdAt", "lastSentAt"])
      .orderBy("createdAt", "desc")
      .execute();
    return { items };
  });

  app.post("/me/searches", async (request, reply) => {
    const body = searchBody.parse(request.body);
    await limit(db, `searches:${signedIn(request).id}`, 50, 86_400);
    const saved = await change(request, (trx, person) =>
      trx
        .insertInto("savedSearch")
        .values({
          accountId: person.id,
          name: body.name,
          filters: JSON.stringify(body.filters),
          frequency: body.frequency,
          lastSentAt: now,
        })
        .returning(["id", "name", "filters", "frequency"])
        .executeTakeFirstOrThrow(),
    );
    return reply.status(201).send(saved);
  });

  app.patch("/me/searches/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .strictObject({
        name: z.string().trim().min(1).max(80),
        filters: chosen,
        frequency: z.enum(["instant", "daily", "weekly", "off"]),
      })
      .partial()
      .refine((value) => Object.keys(value).length > 0)
      .parse(request.body);
    const saved = await change(request, (trx, person) =>
      trx
        .updateTable("savedSearch")
        .set({
          name: body.name,
          frequency: body.frequency,
          // Alerts start from now for new filters, and for a search that was off.
          ...(body.filters && { filters: JSON.stringify(body.filters), seenUntil: now }),
          ...(!body.filters &&
            body.frequency && { seenUntil: sql<Date>`case when frequency = 'off' then now() else seen_until end` }),
        })
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .returning(["id", "name", "filters", "frequency"])
        .executeTakeFirst(),
    );
    if (!saved) throw new AppError("NOT_FOUND");
    return saved;
  });

  app.delete("/me/searches/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, (trx, person) =>
      trx.deleteFrom("savedSearch").where("id", "=", id).where("accountId", "=", person.id).execute(),
    );
    return reply.status(204).send();
  });
}
