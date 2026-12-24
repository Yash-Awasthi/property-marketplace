import type { FastifyInstance } from "fastify";
import { sql } from "../../db.ts";

export function sitemap(app: FastifyInstance) {
  const { db } = app;

  /** Addresses for search engines. Demonstration properties stay out. */
  app.get("/sitemap", async () => {
    const items = await db
      .selectFrom("property")
      .where("status", "=", "open")
      .where(sql<boolean>`details ->> 'demonstration' is null`)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom("offer")
            .whereRef("offer.propertyId", "=", "property.id")
            .where("offer.status", "=", "live")
            .select("offer.id"),
        ),
      )
      .select(["id", "updatedAt"])
      .orderBy("updatedAt", "desc")
      .limit(20_000)
      .execute();
    return { items };
  });
}
