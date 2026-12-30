import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql } from "../db.ts";
import { PROPERTY_TYPES } from "../matching.ts";
import { registeredByPlace } from "../registered-prices.ts";
import { settings, switches } from "../settings.ts";

/**
 * A project is left out: its first price is for one unit and its area is the whole site. So is a paying guest house,
 * whose price is for a bed.
 */
export const RATED = PROPERTY_TYPES.filter((type) => type !== "project" && type !== "pg");

export const MINIMUM = settings.trendMinimumRecords;

/** One asking rate for each open property, so that many sellers of one home count once. */
export const askingRates = (intent: "sale" | "rent") => sql`(
  select p.id, p.locality_id, p.type, avg(o.price_paise::float8 / p.area_sqft::float8) as rate
  from offer o join property p on p.id = o.property_id
  where o.status = 'live' and p.status = 'open' and o.intent = ${intent}::offer_intent group by p.id)`;

export const QUARTILES = sql`percentile_cont(array[0.25, 0.5, 0.75]) within group (order by r.rate)`;

export async function insights(app: FastifyInstance) {
  const { db } = app;

  /** Asking prices per square foot by locality. Too few records give no figure. */
  app.get("/prices", async (request) => {
    const { intent, type, page } = z
      .strictObject({
        intent: z.enum(["sale", "rent"]),
        type: z.enum(RATED),
        /** Of the registered sales. */
        page: z.coerce.number().int().min(1).max(1000).default(1),
      })
      .parse(request.query);
    const { rows } = await sql<{
      id: string;
      nameEn: string;
      nameHi: string | null;
      records: number;
      rates: number[] | null;
    }>`
      select l.id, l.name_en, l.name_hi, count(*)::int as records,
        ${QUARTILES} as rates
      from ${askingRates(intent)} r join locality l on l.id = r.locality_id
      where r.type = ${type}::property_type
      group by l.id order by records desc, l.name_en limit 100`.execute(db);
    const items = rows.map(({ rates, ...row }) => {
      const [low = null, middle = null, high = null] =
        row.records >= MINIMUM && rates ? rates.map((rate) => Math.round(rate)) : [];
      return { ...row, low, middle, high };
    });
    // Apart from the asking prices, and only of sales.
    const registered =
      switches.registeredPrices && intent === "sale" ? await registeredByPlace(db, type, page) : undefined;
    return { items, minimum: MINIMUM, registered: registered?.items, moreRegistered: registered?.more };
  });
}
