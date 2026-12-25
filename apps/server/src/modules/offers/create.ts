import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { lock, now, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { keepFacts } from "../../facts.ts";
import { change, idParam, limit, type Person, signedIn } from "../../http.ts";
import {
  findListingPlace,
  findMatches,
  joinOrCreate,
  propertyInput,
  refuseWrongPlace,
  tellCandidates,
} from "../../matching.ts";
import { officeFor } from "../../office.ts";
import { settings } from "../../settings.ts";
import { visibility } from "../../visibility.ts";
import { fullOffer, OPEN, ownOffer, terms } from "./shared.ts";

/** The seller's yes to a public exact place names the text it was given to. */
function agreed(text: string | undefined) {
  if (text === settings.publicPlaceText) return { publicPlaceAgreedAt: now, publicPlaceText: text };
  throw new AppError("BAD_REQUEST", {
    fields: { publicPlace: "Agree that the exact place is shown on the map" },
    problems: { publicPlace: { code: "public_place" } },
  });
}

/** An offer joins a page that everyone can see, or a property where this person has offered before. */
async function mayJoin(trx: Trx, person: Person, propertyId: string): Promise<boolean> {
  if ((await visibility(trx, propertyId)).page !== "hidden") return true;
  const own = await trx
    .selectFrom("offer")
    .innerJoin("property", "property.id", "offer.propertyId")
    .where("offer.propertyId", "=", propertyId)
    .where("offer.sellerId", "=", person.id)
    .where("property.status", "!=", "merged")
    .select("offer.id")
    .limit(1)
    .executeTakeFirst();
  return own !== undefined;
}

export async function create(app: FastifyInstance) {
  const { db } = app;

  app.post("/properties/match", async (request) => {
    const person = signedIn(request);
    await limit(db, `match:${person.id}`, 120, 3600);
    const input = propertyInput.parse(request.body);
    return db.transaction().execute(async (trx) => {
      const place = await findListingPlace(trx, input.localityId);
      await refuseWrongPlace(trx, place, input);
      const { exact, possible } = await findMatches(trx, input, place);
      if (exact[0]) {
        // Of a draft or an offer in review, only that it exists.
        if ((await visibility(trx, exact[0])).page !== "public") return { result: "same" };
        const property = await trx
          .selectFrom("property")
          .where("id", "=", exact[0])
          .select(["id", "typedAddress", "areaSqft", "type", "latitude", "longitude"])
          .executeTakeFirstOrThrow();
        return { result: "same", property };
      }
      return possible.length ? { result: "possible", ...tellCandidates(possible) } : { result: "new" };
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
        publicPlace: z.string().max(20).optional(),
      })
      .refine((value) => Boolean(value.property) !== Boolean(value.propertyId), "Send a property or its id")
      .parse(request.body);
    const person = signedIn(request);
    const yes = agreed(body.publicPlace);
    await limit(db, `offer:${person.id}`, 60, 86_400);

    const saved = await change(request, async (trx) => {
      let target = { propertyId: body.propertyId!, joined: true };
      if (body.property) target = await joinOrCreate(trx, person, body.property, body.different);
      else if (!(await mayJoin(trx, person, body.propertyId!))) throw new AppError("NOT_FOUND");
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
          ...yes,
          propertyId: target.propertyId,
          sellerId: person.id,
          sellerRole: body.sellerRole,
          // An owner sells for themself, a broker or builder for the office they work in.
          organisationId: ["broker", "builder"].includes(body.sellerRole) ? await officeFor(trx, "list") : null,
          intent: body.intent,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      if (body.property) await keepFacts(trx, target.propertyId, id, person.id, body.property);
      return { id, ...target };
    });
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
