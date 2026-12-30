import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../acting.ts";
import { limit } from "../http.ts";
import { addressOf } from "../limits.ts";

/** Also without an account. The address of the page comes without its question part, which can hold a search. */
export async function feedback(app: FastifyInstance) {
  const { db } = app;
  app.post("/feedback", { config: { who: "anyone" } }, async (request, reply) => {
    const body = z
      .strictObject({
        rating: z.int().min(1).max(5),
        body: z.string().trim().max(2000).default(""),
        page: z
          .string()
          .regex(/^\/[^?#\s]*$/)
          .max(300)
          .optional(),
      })
      .parse(request.body);
    await limit(db, `feedback:${request.person?.id ?? addressOf(request)}`, 5, 86_400);
    await asSystem(() =>
      db
        .insertInto("feedback")
        .values({ ...body, page: body.page ?? null, accountId: request.person?.id ?? null })
        .execute(),
    );
    return reply.status(201).send({ received: true });
  });
}
