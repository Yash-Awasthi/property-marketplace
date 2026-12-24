import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn } from "../../http.ts";
import { member } from "./shared.ts";

export function reviews(app: FastifyInstance) {
  const { db } = app;

  app.post("/visits/:id/review", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ rating: z.int().min(1).max(5), body: z.string().trim().min(10).max(2000) })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const visit = await trx.selectFrom("visit").where("id", "=", id).selectAll().executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, visit.conversationId);
      if (visit.status !== "completed") throw new AppError("WRONG_STEP");
      const row = await trx
        .insertInto("review")
        .values({
          visitId: id,
          authorId: person.id,
          subjectId: conversation.otherId,
          rating: body.rating,
          body: body.body,
        })
        .onConflict((conflict) => conflict.doNothing())
        .returning(["id", "rating", "body", "createdAt"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.get("/me/reviews", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("review")
      .innerJoin("account", "account.id", "review.authorId")
      .where("review.subjectId", "=", person.id)
      .where("review.hiddenReason", "is", null)
      .select([
        "review.id",
        "review.rating",
        "review.body",
        "review.reply",
        "review.createdAt",
        "account.displayName as author",
      ])
      .orderBy("review.createdAt", "desc")
      .limit(100)
      .execute();
    return { items };
  });

  app.post("/reviews/:id/reply", async (request) => {
    const { id } = idParam.parse(request.params);
    const { reply: text } = z.object({ reply: z.string().trim().min(1).max(2000) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("review")
        .set({ reply: text })
        .where("id", "=", id)
        .where("subjectId", "=", person.id)
        .where("reply", "is", null)
        .returning(["id", "reply"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      return row;
    });
  });
}
