import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql } from "../../db.ts";
import { idParam, signedIn } from "../../http.ts";
import { sellsAs } from "../../office.ts";
import { cursor, exactTime, page, search } from "../../pages.ts";
import { fullOffer } from "./shared.ts";

export async function list(app: FastifyInstance) {
  const { db } = app;

  const listInput = z.object({
    limit: z.coerce.number().int().min(1).max(200).default(200),
    after: cursor.optional(),
    property: z.uuid().optional(),
    state: z.enum(["draft", "checking", "live", "paused", "closed", "expired", "removed"]).optional(),
    q: search,
    /** The own ones only, or also those of the office. */
    whose: z.enum(["own", "office"]).default("office"),
  });

  app.get("/me/offers", async (request) => {
    const person = signedIn(request);
    const { limit, after, property, state, q, whose } = listInput.parse(request.query);
    const rows = await db
      .selectFrom("offer")
      .innerJoin("property", "property.id", "offer.propertyId")
      .innerJoin("locality", "locality.id", "property.localityId")
      .innerJoin("account", "account.id", "offer.sellerId")
      .where(whose === "own" ? sql<boolean>`offer.seller_id = ${person.id}` : sellsAs("offer", person.id, "list"))
      .select((eb) => [
        "offer.id",
        "offer.sellerId",
        "account.displayName as sellerName",
        "offer.propertyId",
        "offer.intent",
        "offer.status",
        "offer.pricePaise",
        "offer.closedReason",
        "offer.claim",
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
        exactTime("offer.updated_at").as("cursorAt"),
      ])
      .$if(property !== undefined, (query) => query.where("offer.propertyId", "=", property!))
      .$if(state !== undefined, (query) => query.where("offer.status", "=", state!))
      .$if(!!q, (query) =>
        query.where(
          sql<boolean>`strpos(lower(concat_ws(' ', property.typed_address, locality.name_en, locality.name_hi)), lower(${q})) > 0`,
        ),
      )
      .$if(after !== undefined, (query) =>
        query.where(sql<boolean>`(offer.updated_at < ${after!.at}::timestamptz
          or (offer.updated_at = ${after!.at}::timestamptz and offer.id > ${after!.id}))`),
      )
      .orderBy("offer.updatedAt", "desc")
      .orderBy("offer.id")
      .limit(limit + 1)
      .execute();
    return page(rows, limit);
  });

  app.get("/offers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return db.transaction().execute((trx) => fullOffer(trx, person, id));
  });
}
