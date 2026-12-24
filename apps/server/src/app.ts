import type { Db } from "./db.ts";
import { buildHttp } from "./http.ts";
import { identity } from "./modules/identity.ts";

export async function buildApp(db: Db) {
  const app = buildHttp(db);
  await app.register(
    async (v1) => {
      await v1.register(identity);
    },
    { prefix: "/v1" },
  );
  return app;
}
