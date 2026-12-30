import type { Db } from "./db.ts";
import { buildHttp } from "./http.ts";
import { bulkImport } from "./modules/bulk-import.ts";
import { care } from "./modules/care.ts";
import { commerce } from "./modules/commerce.ts";
import { conversations } from "./modules/conversations.ts";
import { duties } from "./modules/duties.ts";
import { feedback } from "./modules/feedback.ts";
import { identity } from "./modules/identity.ts";
import { insights } from "./modules/insights.ts";
import { leads } from "./modules/leads.ts";
import { liveSocket } from "./modules/live-socket.ts";
import { localityReviews } from "./modules/locality-reviews.ts";
import { market } from "./modules/market.ts";
import { media } from "./modules/media.ts";
import { offers } from "./modules/offers.ts";
import { organisations } from "./modules/organisations.ts";
import { partners } from "./modules/partners.ts";
import { passkeys } from "./modules/passkeys.ts";
import { places } from "./modules/places.ts";
import { projects } from "./modules/projects.ts";
import { properties } from "./modules/properties.ts";
import { searchModule } from "./modules/search.ts";
import { staffModule } from "./modules/staff.ts";
import { trust } from "./modules/trust.ts";

const MODULES = [
  identity,
  passkeys,
  places,
  offers,
  properties,
  media,
  searchModule,
  market,
  insights,
  conversations,
  liveSocket,
  trust,
  staffModule,
  care,
  feedback,
  duties,
  commerce,
  projects,
  organisations,
  bulkImport,
  leads,
  localityReviews,
  partners,
];

export async function buildApp(db: Db) {
  const app = buildHttp(db);
  await app.register(
    async (v1) => {
      for (const module of MODULES) await v1.register(module);
    },
    { prefix: "/v1" },
  );
  return app;
}
