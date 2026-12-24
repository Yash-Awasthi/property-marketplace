import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql } from "../db.ts";
import { AppError } from "../errors.ts";
import { change, idParam } from "../http.ts";
import { plain, soundKey } from "../names.ts";
import { settings } from "../settings.ts";
import { stateRules } from "../state-rules.ts";

export async function places(app: FastifyInstance) {
  const { db } = app;

  app.get("/localities", async (request) => {
    const { q, state } = z
      .object({ q: z.string().trim().min(1).max(80), state: z.string().length(2).optional() })
      .parse(request.query);
    const text = plain(q).toLowerCase();
    const sound = soundKey(q);
    const starts = `${text.replace(/[\\%_]/g, "\\$&")}%`;
    const items = await db
      .selectFrom("locality")
      .$if(state !== undefined, (query) => query.where("stateCode", "=", state!))
      .where((eb) =>
        eb.or([
          eb("nameEn", "ilike", starts),
          eb("nameHi", "ilike", starts),
          sql<boolean>`${text} <% name_en`,
          ...(sound.length > 1
            ? [sql<boolean>`search_keys like ${`%${sound}%`}`, sql<boolean>`${sound} <% search_keys`]
            : []),
        ]),
      )
      .select(["id", "nameEn", "nameHi", "district", "tehsil", "stateCode", "latitude", "longitude"])
      .orderBy(sql`(name_en ilike ${starts} or name_hi ilike ${starts})`, "desc")
      .orderBy(
        sql`greatest(similarity(name_en, ${text}), similarity(coalesce(name_hi, ''), ${text}), word_similarity(${sound}, search_keys))`,
        "desc",
      )
      .orderBy("nameEn")
      .limit(10)
      .execute();
    return { items };
  });

  app.get("/localities/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const place = await db
      .selectFrom("locality")
      .where("id", "=", id)
      .select(["id", "nameEn", "nameHi", "district", "tehsil", "stateCode", "latitude", "longitude", "radiusKm"])
      .executeTakeFirst();
    if (!place) throw new AppError("NOT_FOUND");
    const counts = await db
      .selectFrom("offer")
      .innerJoin("property", "property.id", "offer.propertyId")
      .where("offer.status", "=", "live")
      .where("property.localityId", "=", id)
      .groupBy("offer.intent")
      .select(["offer.intent", sql<number>`count(distinct property.id)`.as("properties")])
      .execute();
    return { ...place, live: Object.fromEntries(counts.map((row) => [row.intent, row.properties])) };
  });

  /** Asking prices only. Months with too few records are left out, not guessed. */
  app.get("/localities/:id/prices", async (request) => {
    const { id } = idParam.parse(request.params);
    const items = await db
      .selectFrom("localityPrice")
      .where("localityId", "=", id)
      .where("recordCount", ">=", settings.trendMinimumRecords)
      .select(["month", "type", "intent", "recordCount", "medianPaisePerSqft"])
      .orderBy("month")
      .execute();
    return { items, minimumRecords: settings.trendMinimumRecords, basis: "asking" };
  });

  app.get("/states", async () => {
    const rows = await db
      .selectFrom("stateRuleSet")
      .distinctOn("stateCode")
      .where("effectiveFrom", "<=", sql<string>`(now() at time zone 'Asia/Kolkata')::date`)
      .orderBy("stateCode")
      .orderBy("version", "desc")
      .select(["stateCode", "openToPublic", "rules", "sources", "effectiveFrom", "version"])
      .execute();
    return { items: rows.map((row) => ({ ...row, rules: stateRules.parse(row.rules) })) };
  });

  app.post("/states/:code/interest", async (request, reply) => {
    const { code } = z.object({ code: z.string().regex(/^[A-Z]{2}$/) }).parse(request.params);
    await change(request, (trx, person) =>
      trx
        .insertInto("stateInterest")
        .values({ accountId: person.id, stateCode: code })
        .onConflict((conflict) => conflict.doNothing())
        .execute(),
    );
    return reply.status(204).send();
  });
}
