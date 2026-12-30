import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { now } from "../../db.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import {
  findListingPlace,
  findMatches,
  propertyInput,
  questions,
  refuseWrongPlace,
  tellCandidates,
} from "../../matching.ts";
import { visibility } from "../../visibility.ts";
import { agreed, INTENTS, SELLER_ROLES, saveOffer } from "./save.ts";
import { fullOffer, ownOffer, terms } from "./shared.ts";

export async function create(app: FastifyInstance) {
  const { db } = app;

  app.post("/properties/match", async (request) => {
    const person = signedIn(request);
    await limit(db, `match:${person.id}`, 120, 3600);
    const input = propertyInput.parse(request.body);
    return db.transaction().execute(async (trx) => {
      const place = await findListingPlace(trx, input.localityId, input);
      await refuseWrongPlace(trx, place, input);
      const { exact, possible } = await findMatches(trx, input, place);
      if (exact[0]) {
        // Of a draft or an offer in review, only that it exists.
        const shown = await visibility(trx, exact[0]);
        if (shown.page !== "public") return { result: "same" };
        const property = await trx
          .selectFrom("property")
          .where("id", "=", exact[0])
          .select(["id", "typedAddress", "areaSqft", "type", "latitude", "longitude"])
          .executeTakeFirstOrThrow();
        return { result: "same", property: { ...property, ...(!shown.exactPlace && shown.centre) } };
      }
      const ask = questions(possible);
      return ask.length ? { result: "possible", ...(await tellCandidates(trx, ask)) } : { result: "new" };
    });
  });

  app.post("/offers", async (request, reply) => {
    const body = z
      .strictObject({
        intent: z.enum(INTENTS),
        sellerRole: z.enum(SELLER_ROLES),
        property: propertyInput.optional(),
        propertyId: z.uuid().optional(),
        /** Beside a property id: the project the seller says it belongs to. */
        projectId: z.uuid().optional(),
        /** The seller has seen the possible matches and says this is another place. */
        different: z.boolean().default(false),
        terms: terms.partial().default({}),
        publicPlace: z.string().max(20).optional(),
      })
      .refine((value) => Boolean(value.property) !== Boolean(value.propertyId), "Send a property or its id")
      .parse(request.body);
    const person = signedIn(request);
    const yes = agreed(body.publicPlace);
    await limit(db, `offer:${person.id}`, 60, 86_400);

    const saved = await change(request, (trx) => saveOffer(trx, person, yes, body));
    return reply.status(201).send(saved);
  });

  /** For offers from before this was asked. */
  app.post("/offers/:id/public-place", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const { publicPlace } = z.object({ publicPlace: z.string().max(20).optional() }).parse(request.body);
    const yes = agreed(publicPlace);
    return change(request, async (trx, person) => {
      await ownOffer(trx, person, id);
      await trx
        .updateTable("offer")
        .set({ ...yes, updatedAt: now })
        .where("id", "=", id)
        .execute();
      return fullOffer(trx, person, id);
    });
  });
}
