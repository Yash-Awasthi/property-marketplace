import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { separable, separableOffer } from "../../merging.ts";
import { evaluateOffer } from "../../publishing.ts";
import { askSecondPerson, reason, refuseOwnCase } from "./shared.ts";

export function matches(app: FastifyInstance) {
  const { db } = app;

  app.post("/staff/matches/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ same: z.boolean(), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const match = await trx
        .selectFrom("matchDecision")
        .where("id", "=", id)
        .where("outcome", "=", "waiting")
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      if (!match) throw new AppError("WRONG_STEP");
      for (const propertyId of [match.propertyId, match.candidateId])
        await refuseOwnCase(trx, person, null, propertyId);
      if (body.same) return askSecondPerson(trx, person, "property.merge", "match", id, body.reason);

      await trx
        .updateTable("matchDecision")
        .set({ outcome: "different", decidedBy: person.id, decidedAt: now, reason: body.reason })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "match.different", { type: "property", id: match.propertyId }, body.reason, {
        candidate: match.candidateId,
      });
      const offers = await trx
        .selectFrom("offer")
        .where("propertyId", "=", match.propertyId)
        .select("id")
        .orderBy("id")
        .execute();
      for (const offer of offers) await evaluateOffer(trx, offer.id);
      return { outcome: "different" };
    });
  });

  /** For a seller whose offer was put on the property of somebody else's home. */
  app.post("/staff/offers/:id/own-property", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      // Refused now, not when the second person agrees.
      const { propertyId } = await separableOffer(trx, id);
      await refuseOwnCase(trx, person, null, propertyId);
      return askSecondPerson(trx, person, "offer.separate", "offer", id, body.reason);
    });
  });

  app.get("/staff/merges", async (request) => {
    staff(request, "reviewer");
    const items = await db
      .selectFrom("propertyMerge")
      .innerJoin("property as old", "old.id", "propertyMerge.fromProperty")
      .innerJoin("property as kept", "kept.id", "propertyMerge.intoProperty")
      .select([
        "propertyMerge.id",
        "propertyMerge.createdAt",
        "propertyMerge.undoneAt",
        "old.typedAddress as oldAddress",
        "kept.id as keptId",
        "kept.typedAddress as keptAddress",
      ])
      .orderBy("propertyMerge.createdAt", "desc")
      .limit(50)
      .execute();
    return { items };
  });

  app.post("/staff/merges/:id/undo", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      // Refused now, not when the second person agrees.
      const { fromProperty, intoProperty } = await separable(trx, id);
      for (const propertyId of [fromProperty, intoProperty]) await refuseOwnCase(trx, person, null, propertyId);
      return askSecondPerson(trx, person, "property.unmerge", "merge", id, body.reason);
    });
  });
}
