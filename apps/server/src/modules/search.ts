import type { FastifyInstance } from "fastify";
import { comparison } from "./search/comparison.ts";
import { routes } from "./search/routes.ts";
import { saved } from "./search/saved.ts";
import { searches } from "./search/searches.ts";
import { similar } from "./search/similar.ts";
import { sitemap } from "./search/sitemap.ts";

export { and, conditions, type Filters, filters, seenByStaff, source, splitWords } from "./search/filters.ts";
export { newer, published, settled, withTimes } from "./search/order.ts";
export { kilometres, type Result, search, withPhotos } from "./search/query.ts";
export { rowConditions } from "./search/rows.ts";
export { forgetNames } from "./search/words.ts";

export async function searchModule(app: FastifyInstance) {
  routes(app);
  saved(app);
  comparison(app);
  sitemap(app);
  similar(app);
  searches(app);
}
