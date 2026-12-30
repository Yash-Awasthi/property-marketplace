import type { FastifyInstance } from "fastify";
import { bySystem } from "./acting.ts";
import { type Db, sql } from "./db.ts";

const EVERY = 60_000;
const seen = new Map<string, number>();

/** Counted in memory, so a search writes nothing. A process that is killed loses at most a minute. */
export function countTops(offerIds: string[]) {
  for (const id of offerIds) seen.set(id, (seen.get(id) ?? 0) + 1);
}

export const saveTops = bySystem(async (db: Db) => {
  if (!seen.size) return;
  const taken = [...seen].sort(([a], [b]) => (a < b ? -1 : 1));
  seen.clear();
  await sql`
    insert into offer_day (offer_id, tops)
    select o.id, t.count from unnest(${taken.map(([id]) => id)}::uuid[], ${taken.map(([, count]) => count)}::int[]) t (id, count)
      join offer o on o.id = t.id order by o.id
    on conflict (offer_id, day) do update set tops = offer_day.tops + excluded.tops`.execute(db);
});

export function saveTopsRegularly(app: FastifyInstance) {
  const save = () =>
    saveTops(app.db).catch((error) => app.log.error({ err: error }, "places above results not counted"));
  const timer = setInterval(save, EVERY).unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await save();
  });
}
