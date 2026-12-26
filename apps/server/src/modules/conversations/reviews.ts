import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn } from "../../http.ts";
import { sellerChanged } from "../../public-change.ts";
import { checkName } from "../identity.ts";
import { member, refuseColleague } from "./shared.ts";

export function reviews(app: FastifyInstance) {
  const { db } = app;

  app.post("/visits/:id/review", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ rating: z.int().min(1).max(5), body: z.string().trim().min(10).max(2000) })
      .parse(request.body);
    // A review and a reply are public, so they pass the same word check as a name.
    checkName("body", body.body);
    const saved = await change(request, async (trx, person) => {
      const visit = await trx.selectFrom("visit").where("id", "=", id).selectAll().executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, visit.conversationId);
      // The listing may have gone to a colleague since the visit. Who met the buyer still reviews them.
      const metBy = visit.sellerId ?? conversation.sellerId;
      if (metBy !== person.id) refuseColleague(conversation);
      if (visit.status !== "completed") throw new AppError("WRONG_STEP");
      if (!conversation.mine && metBy !== person.id) throw new AppError("NOT_ALLOWED");
      const subjectId = conversation.mine ? metBy : conversation.buyerId;
      const row = await trx
        .insertInto("review")
        .values({
          visitId: id,
          authorId: person.id,
          subjectId,
          rating: body.rating,
          body: body.body,
        })
        .onConflict((conflict) => conflict.doNothing())
        .returning(["id", "rating", "body", "createdAt"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await sellerChanged(trx, subjectId);
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.get("/me/reviews", async (request) => {
    const person = signedIn(request);
    const [items, written] = await Promise.all([
      db
        .selectFrom("review")
        .innerJoin("account", "account.id", "review.authorId")
        .where("review.subjectId", "=", person.id)
        .where("review.hiddenAt", "is", null)
        .where("review.hiddenReason", "is", null)
        .select([
          "review.id",
          "review.rating",
          "review.body",
          sql<string | null>`case when review.reply_hidden_at is null then review.reply end`.as("reply"),
          "review.replyHiddenReason",
          "review.createdAt",
          "account.displayName as author",
        ])
        .orderBy("review.createdAt", "desc")
        .limit(100)
        .execute(),
      // The author learns here why a review of theirs is gone.
      db
        .selectFrom("review")
        .where("authorId", "=", person.id)
        .select(["id", "visitId", "rating", "body", "createdAt", "hiddenAt", "hiddenReason"])
        .orderBy("createdAt", "desc")
        .limit(100)
        .execute(),
    ]);
    return { items, written };
  });

  app.post("/reviews/:id/reply", async (request) => {
    const { id } = idParam.parse(request.params);
    const { reply: text } = z.object({ reply: z.string().trim().min(1).max(2000) }).parse(request.body);
    checkName("reply", text);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("review")
        .set({ reply: text })
        .where("id", "=", id)
        .where("subjectId", "=", person.id)
        .where("reply", "is", null)
        .where("hiddenAt", "is", null)
        .where("hiddenReason", "is", null)
        .returning(["id", "reply"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      return row;
    });
  });
}
