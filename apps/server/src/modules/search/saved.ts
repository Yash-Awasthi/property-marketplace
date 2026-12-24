import type { FastifyInstance } from "fastify";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn } from "../../http.ts";
import { propertyCards } from "./query.ts";

export function saved(app: FastifyInstance) {
  const { db } = app;
  const cards = propertyCards(db);

  app.put("/me/saved/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      const property = await trx
        .selectFrom("property")
        .where("id", "=", id)
        .where("status", "!=", "merged")
        .select("id")
        .executeTakeFirst();
      if (!property) throw new AppError("NOT_FOUND");
      await trx
        .insertInto("savedProperty")
        .values({ accountId: person.id, propertyId: id })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
    return reply.status(204).send();
  });

  app.delete("/me/saved/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, (trx, person) =>
      trx.deleteFrom("savedProperty").where("accountId", "=", person.id).where("propertyId", "=", id).execute(),
    );
    return reply.status(204).send();
  });

  app.get("/me/saved", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("savedProperty")
      .where("accountId", "=", person.id)
      .select("propertyId")
      .orderBy("savedAt", "desc")
      .limit(200)
      .execute();
    return { items: await cards(rows.map((row) => row.propertyId)) };
  });
}
