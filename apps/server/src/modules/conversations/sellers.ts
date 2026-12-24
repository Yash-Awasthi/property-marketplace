import type { FastifyInstance } from "fastify";
import { now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { idParam } from "../../http.ts";

export function sellers(app: FastifyInstance) {
  const { db } = app;

  app.get("/sellers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const account = await db
      .selectFrom("account")
      .where("id", "=", id)
      .where("status", "in", ["active", "restricted"])
      .select(["id", "displayName as name", "createdAt as since"])
      .executeTakeFirst();
    const offers = await db
      .selectFrom("offer")
      .innerJoin("property", "property.id", "offer.propertyId")
      .where("offer.sellerId", "=", id)
      .where("offer.status", "=", "live")
      .select([
        "offer.id",
        "offer.propertyId",
        "offer.intent",
        "offer.pricePaise",
        "offer.sellerRole",
        "property.type",
        "property.typedAddress",
        "property.areaSqft",
      ])
      .orderBy("offer.publishedAt", "desc")
      .limit(50)
      .execute();
    // Only people who offer something have a public page.
    if (!account || !offers.length) throw new AppError("NOT_FOUND");
    const checks = await db
      .selectFrom("verification")
      .where("accountId", "=", id)
      .where("result", "=", "passed")
      .where((eb) => eb.or([eb("expiresAt", "is", null), eb("expiresAt", ">", now)]))
      .distinctOn("kind")
      .select(["kind", "provider", "checkedAt", "expiresAt"])
      .orderBy("kind")
      .orderBy("createdAt", "desc")
      .execute();
    const reviews = await db
      .selectFrom("review")
      .innerJoin("account", "account.id", "review.authorId")
      .where("review.subjectId", "=", id)
      .where("review.hiddenReason", "is", null)
      .select([
        "review.id",
        "review.rating",
        "review.body",
        "review.reply",
        "review.createdAt",
        sql<string>`split_part(account.display_name, ' ', 1)`.as("author"),
      ])
      .orderBy("review.createdAt", "desc")
      .limit(20)
      .execute();
    return { ...account, offers, checks, reviews };
  });
}
