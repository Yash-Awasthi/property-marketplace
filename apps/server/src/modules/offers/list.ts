import type { FastifyInstance } from "fastify";
import { sql } from "../../db.ts";
import { idParam, signedIn } from "../../http.ts";
import { fullOffer } from "./shared.ts";

export async function list(app: FastifyInstance) {
  const { db } = app;

  app.get("/me/offers", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("offer")
      .innerJoin("property", "property.id", "offer.propertyId")
      .innerJoin("locality", "locality.id", "property.localityId")
      .where("offer.sellerId", "=", person.id)
      .select((eb) => [
        "offer.id",
        "offer.propertyId",
        "offer.intent",
        "offer.status",
        "offer.pricePaise",
        "offer.closedReason",
        "offer.availabilityConfirmedAt",
        "offer.updatedAt",
        "property.type",
        "property.typedAddress",
        "property.areaSqft",
        "locality.nameEn",
        "locality.nameHi",
        eb
          .selectFrom("media")
          .whereRef("media.offerId", "=", "offer.id")
          .where("media.kind", "=", "photo")
          .where("media.state", "=", "ready")
          .orderBy("media.position")
          .orderBy("media.id")
          .limit(1)
          .select("media.variants")
          .as("photo"),
        eb
          .selectFrom("offerCheck")
          .whereRef("offerCheck.offerId", "=", "offer.id")
          .where("offerCheck.result", "!=", "passed")
          .select(sql<number>`count(*)`.as("count"))
          .as("checksLeft"),
      ])
      .orderBy("offer.updatedAt", "desc")
      .limit(200)
      .execute();
    return { items };
  });

  app.get("/offers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return db.transaction().execute((trx) => fullOffer(trx, person, id));
  });
}
