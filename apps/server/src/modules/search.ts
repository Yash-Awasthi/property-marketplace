import type { FastifyInstance } from "fastify";
import { comparison } from "./search/comparison.ts";
import { routes } from "./search/routes.ts";
import { saved } from "./search/saved.ts";
import { searches } from "./search/searches.ts";
import { sitemap } from "./search/sitemap.ts";

export { type Filters, filters } from "./search/filters.ts";
export { kilometres, type Result, search, withPhotos } from "./search/query.ts";

export async function searchModule(app: FastifyInstance) {
  routes(app);
  saved(app);
  comparison(app);
  sitemap(app);
  searches(app);
}
