import type { FastifyInstance } from "fastify";
import { AppError } from "../../errors.ts";
import { change, idParam } from "../../http.ts";

export function blocks(app: FastifyInstance) {
  app.put("/me/blocks/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      if (id === person.id) throw new AppError("BAD_REQUEST");
      await trx
        .insertInto("accountBlock")
        .values({ blockerId: person.id, blockedId: id })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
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
