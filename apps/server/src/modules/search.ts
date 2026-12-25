import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { comparison } from "./search/comparison.ts";
import type { Filters } from "./search/filters.ts";
import { read, routes } from "./search/routes.ts";
import { saved } from "./search/saved.ts";
import { searches } from "./search/searches.ts";
import { similar } from "./search/similar.ts";
import { sitemap } from "./search/sitemap.ts";

export { and, conditions, type Filters, filters, seenByStaff, source, splitWords } from "./search/filters.ts";
export { newer, published, settled, withTimes } from "./search/order.ts";
export { kilometres, type Result, search, withPhotos } from "./search/query.ts";
export { newIn, rowConditions } from "./search/rows.ts";
export { forgetNames } from "./search/words.ts";

/** The filters of a saved search as the search page would use them, or null when they no longer fit. */
export function savedFilters(query: unknown): Filters | null {
  try {
    return read(query);
  } catch (error) {
    if (error instanceof z.ZodError) return null;
    throw error;
  }
}

export async function searchModule(app: FastifyInstance) {
  routes(app);
  saved(app);
  comparison(app);
  sitemap(app);
  similar(app);
  searches(app);
}
