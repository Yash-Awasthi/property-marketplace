import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { lock } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, limit, signedIn } from "../../http.ts";
import { findMatches, findPlace, joinOrCreate, propertyInput } from "../../matching.ts";
import { OPEN, terms } from "./shared.ts";

export async function create(app: FastifyInstance) {
  const { db } = app;

  app.post("/properties/match", async (request) => {
    const person = signedIn(request);
    await limit(db, `match:${person.id}`, 120, 3600);
    const input = propertyInput.parse(request.body);
    return db.transaction().execute(async (trx) => {
      const { exact, possible } = await findMatches(trx, input, await findPlace(trx, input.localityId));
      if (exact[0]) {
        const property = await trx
          .selectFrom("property")
          .where("id", "=", exact[0])
          .select(["id", "typedAddress", "areaSqft", "type", "latitude", "longitude"])
          .executeTakeFirstOrThrow();
        return { result: "same", property };
      }
      return possible.length ? { result: "possible", candidates: possible } : { result: "new" };
    });
  });

  app.post("/offers", async (request, reply) => {
    const body = z
      .strictObject({
        intent: z.enum(["sale", "rent"]),
        sellerRole: z.enum(["owner", "representative", "broker", "builder"]),
        property: propertyInput.optional(),
        propertyId: z.uuid().optional(),
        /** The seller has seen the possible matches and says this is another place. */
        different: z.boolean().default(false),
        terms: terms.partial().default({}),
      })
      .refine((value) => Boolean(value.property) !== Boolean(value.propertyId), "Send a property or its id")
      .parse(request.body);
    const person = signedIn(request);
    await limit(db, `offer:${person.id}`, 60, 86_400);

    const saved = await change(request, async (trx) => {
      let target = { propertyId: body.propertyId!, joined: true };
      if (body.property) target = await joinOrCreate(trx, person, body.property, body.different);
      else {
        const found = await trx
          .selectFrom("property")
          .where("id", "=", body.propertyId!)
          .where("status", "!=", "merged")
          .select("id")
          .executeTakeFirst();
        if (!found) throw new AppError("NOT_FOUND");
      }
      await lock(trx, `offer|${target.propertyId}|${person.id}|${body.intent}`);
      const already = await trx
        .selectFrom("offer")
        .where("propertyId", "=", target.propertyId)
        .where("sellerId", "=", person.id)
        .where("intent", "=", body.intent)
        .where("status", "in", [...OPEN])
        .select("id")
        .executeTakeFirst();
      if (already) throw new AppError("ALREADY_LISTED", { extra: { offerId: already.id } });
      const { id } = await trx
        .insertInto("offer")
        .values({
          ...body.terms,
          propertyId: target.propertyId,
          sellerId: person.id,
          sellerRole: body.sellerRole,
          intent: body.intent,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return { id, ...target };
    });
    return reply.status(201).send(saved);
  });
}
