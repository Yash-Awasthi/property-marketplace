import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";

export function landRecord(app: FastifyInstance) {
  app.post("/staff/properties/:id/land-record", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ source: z.string().trim().min(3).max(200), record: z.record(z.string().max(60), z.string().max(500)) })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const property = await trx.selectFrom("property").where("id", "=", id).select("id").executeTakeFirst();
      if (!property) throw new AppError("NOT_FOUND");
      const row = await trx
        .insertInto("landRecord")
        .values({ propertyId: id, source: body.source, record: JSON.stringify(body.record) })
        .returning(["id", "fetchedAt"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "land_record.add", { type: "property", id }, body.source);
      return row;
    });
    return reply.status(201).send(saved);
  });
}
