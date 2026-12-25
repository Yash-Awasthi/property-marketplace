import type { FastifyInstance } from "fastify";
import { asSystem } from "../../acting.ts";
import { sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn } from "../../http.ts";
import { cancelVisitsWith } from "../conversations.ts";

export function blocks(app: FastifyInstance) {
  app.get("/me/blocks", async (request) => {
    const person = signedIn(request);
    const rows = await request.server.db
      .selectFrom("accountBlock")
      .where("blockerId", "=", person.id)
      .select("blockedId")
      .execute();
    return { items: rows.map((row) => row.blockedId) };
  });

  app.put("/me/blocks/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      if (id === person.id) throw new AppError("BAD_REQUEST");
      const other = await trx.selectFrom("account").where("id", "=", id).select("id").executeTakeFirst();
      if (!other) throw new AppError("NOT_FOUND");
      const added = await trx
        .insertInto("accountBlock")
        .values({ blockerId: person.id, blockedId: id })
        .onConflict((conflict) => conflict.doNothing())
        .returning("blockedId")
        .executeTakeFirst();
      // For the server processes only, never for a browser: the other person is not told.
      if (added) {
        const event = JSON.stringify({ blockerId: person.id, blockedId: id });
        await sql`select pg_notify('account_blocked', ${event})`.execute(trx);
        await asSystem(() => cancelVisitsWith(trx, person.id, id));
      }
    });
    return reply.status(204).send();
  });

  app.delete("/me/blocks/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, (trx, person) =>
      trx.deleteFrom("accountBlock").where("blockerId", "=", person.id).where("blockedId", "=", id).execute(),
    );
    return reply.status(204).send();
  });
}
