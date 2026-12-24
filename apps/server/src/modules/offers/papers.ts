import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../errors.ts";
import { change, idParam } from "../../http.ts";
import { fullOffer, OPEN } from "./shared.ts";

export async function papers(app: FastifyInstance) {
  /** One paper of the state's checklist. Buyers see only whether it was given and reviewed. */
  app.post("/offers/:id/papers", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z.object({ kind: z.string().max(40), documentId: z.uuid() }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const offer = await fullOffer(trx, person, id);
      if (!(OPEN as readonly string[]).includes(offer.status)) throw new AppError("WRONG_STEP");
      const document = await trx
        .selectFrom("document")
        .where("id", "=", body.documentId)
        .where("accountId", "=", person.id)
        .where("kind", "=", "checklist")
        .where("state", "in", ["checking", "ready"])
        .select("id")
        .executeTakeFirst();
      if (!document || !offer.checklist.some((paper) => paper.kind === body.kind)) throw new AppError("NOT_FOUND");
      return trx
        .insertInto("offerPaper")
        .values({ offerId: id, kind: body.kind, documentId: document.id })
        .returning(["id", "kind", "result"])
        .executeTakeFirstOrThrow();
    });
    return reply.status(201).send(saved);
  });
}
