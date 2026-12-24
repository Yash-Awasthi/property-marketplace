import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { AppError } from "../../errors.ts";
import { change, signedIn } from "../../http.ts";
import { shownCards, visibilityOf } from "../../visibility.ts";
import { list } from "./filters.ts";
import { propertyCards } from "./query.ts";

export function comparison(app: FastifyInstance) {
  const { db } = app;
  const cards = propertyCards(db);

  app.get("/me/comparison", { config: { reads: "page" } }, async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("comparisonItem")
      .where("accountId", "=", person.id)
      .select("propertyId")
      .orderBy("slot")
      .execute();
    return { items: await shownCards(db, await cards(rows.map((row) => row.propertyId))) };
  });

  app.put("/me/comparison", async (request) => {
    const { properties } = z
      .object({
        properties: z
          .array(z.uuid())
          .max(4)
          .refine((ids) => new Set(ids).size === ids.length, "Each property once"),
      })
      .parse(request.body);
    await change(request, async (trx, person) => {
      const before = await trx
        .deleteFrom("comparisonItem")
        .where("accountId", "=", person.id)
        .returning("propertyId")
        .execute();
      if (!properties.length) return;
      const kept = new Set(before.map((row) => row.propertyId));
      const seen = await visibilityOf(trx, properties);
      // A property that has closed since it was added may stay, but none is added.
      const refused = properties.some((id) => {
        const page = seen.get(id)?.page ?? "hidden";
        return page === "hidden" || (page === "closed" && !kept.has(id));
      });
      if (refused) throw new AppError("NOT_FOUND");
      await trx
        .insertInto("comparisonItem")
        .values(properties.map((propertyId, index) => ({ accountId: person.id, slot: index + 1, propertyId })))
        .execute();
    });
    return { items: await shownCards(db, await cards(properties)) };
  });

  /** Lets a visitor compare without an account. */
  app.get("/properties", async (request) => {
    const { ids } = z.object({ ids: list(z.uuid()).pipe(z.array(z.uuid()).min(1).max(4)) }).parse(request.query);
    const shown = await shownCards(db, await cards(ids));
    return { items: shown.filter((card) => card.page === "public") };
  });
}
