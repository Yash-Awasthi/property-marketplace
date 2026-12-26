import type { FastifyRequest } from "fastify";
import { keyedHash } from "./crypto.ts";
import { type Db, sql } from "./db.ts";

const ROBOTS = /bot|crawl|spider|slurp|facebookexternalhit|headless|preview|curl|wget|python|httpclient/i;

export const isRobot = (agent: string | undefined) => !agent || ROBOTS.test(agent);

const waiting = new Map<string, { offerId: string; visitor: string }>();
/** Views go back after a failed write only up to here, so that a long fault does not fill the memory. */
const MOST_WAITING = 100_000;

/** Notes a view in memory. One visitor counts once a day for each offer, and sellers not for their own. */
export function countViews(request: FastifyRequest, offers: { offerId: string; sellerId: string }[]) {
  const agent = request.headers["user-agent"];
  if (request.method !== "GET" || isRobot(agent)) return;
  const person = request.person?.id;
  // The day is part of the mark, so the visits of one person cannot be joined across days.
  const day = new Date().toISOString().slice(0, 10);
  const visitor = keyedHash(`view|${day}|${person ?? `${request.ip}|${agent}`}`).toString("hex");
  for (const { offerId, sellerId } of offers) {
    if (sellerId !== person) waiting.set(`${offerId}|${visitor}`, { offerId, visitor });
  }
}

export async function writeViews(db: Db) {
  if (!waiting.size) return;
  const taken = [...waiting];
  const views = taken.map(([, view]) => view);
  waiting.clear();
  // Ordered, so that two servers writing at once do not block each other for good.
  await sql`
    with fresh as (
      insert into offer_view (offer_id, visitor)
      select offer_id, decode(visitor, 'hex')
      from unnest(${views.map((view) => view.offerId)}::uuid[], ${views.map((view) => view.visitor)}::text[]) as seen(offer_id, visitor)
      order by 1, 2
      on conflict do nothing
      returning offer_id
    )
    insert into offer_day (offer_id, views)
    select offer_id, count(*)::int from fresh group by offer_id order by offer_id
    on conflict (offer_id, day) do update set views = offer_day.views + excluded.views`
    .execute(db)
    .catch((error) => {
      for (const [key, view] of taken) if (waiting.size < MOST_WAITING) waiting.set(key, view);
      throw error;
    });
}
