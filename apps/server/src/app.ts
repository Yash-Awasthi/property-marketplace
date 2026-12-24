import type { Db } from "./db.ts";
import { buildHttp } from "./http.ts";
import { commerce } from "./modules/commerce.ts";
import { conversations } from "./modules/conversations.ts";
import { duties } from "./modules/duties.ts";
import { identity } from "./modules/identity.ts";
import { insights } from "./modules/insights.ts";
import { liveSocket } from "./modules/live-socket.ts";
import { market } from "./modules/market.ts";
import { media } from "./modules/media.ts";
import { offers } from "./modules/offers.ts";
import { passkeys } from "./modules/passkeys.ts";
import { places } from "./modules/places.ts";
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
  duties,
  commerce,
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
