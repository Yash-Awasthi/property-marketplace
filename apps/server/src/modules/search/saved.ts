import type { FastifyInstance } from "fastify";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn } from "../../http.ts";
import { shownCards, visibility } from "../../visibility.ts";
import { countSave } from "../leads.ts";
import { propertyCards } from "./query.ts";

export function saved(app: FastifyInstance) {
  const { db } = app;
  const cards = propertyCards(db);

  app.put("/me/saved/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      const kept = await trx
        .selectFrom("savedProperty")
        .where("accountId", "=", person.id)
        .where("propertyId", "=", id)
        .select("propertyId")
        .executeTakeFirst();
      if (kept) return;
      if ((await visibility(trx, id)).page !== "public") throw new AppError("NOT_FOUND");
      await trx
        .insertInto("savedProperty")
        .values({ accountId: person.id, propertyId: id })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
      await countSave(trx, person.id, id);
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

  app.get("/me/saved", { config: { reads: "page" } }, async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("savedProperty")
      .where("accountId", "=", person.id)
      .select("propertyId")
      .orderBy("savedAt", "desc")
      .limit(200)
      .execute();
    return { items: await shownCards(db, await cards(rows.map((row) => row.propertyId))) };
  });
}
