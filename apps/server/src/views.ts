import type { FastifyRequest } from "fastify";
import { bySystem } from "./acting.ts";
import { keyedHash, keyedHashes } from "./crypto.ts";
import { type Db, sql } from "./db.ts";

const ROBOTS = /bot|crawl|spider|slurp|facebookexternalhit|headless|preview|curl|wget|python|httpclient/i;

export const isRobot = (agent: string | undefined) => !agent || ROBOTS.test(agent);

const waiting = new Map<string, { offerId: string; visitor: string }>();
const viewers = new Map<string, { propertyId: string; mark: string }>();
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

/**
 * How many accounts opened this property, with the one that asks. Each counts once, for good, and a seller not for
 * their own. Somebody who is not signed in changes nothing.
 */
export const viewsWith = bySystem(
  async (db: Db, propertyId: string, offers: { sellerId: string }[], person: string | undefined): Promise<number> => {
    const marks = person ? keyedHashes(`viewer|${propertyId}|${person}`).map((mark) => mark.toString("hex")) : [];
    const { rows } = await sql<{ views: number; seen: boolean }>`
      select views_of(${propertyId}) as views, exists (select 1 from property_viewer
        where property_id = ${propertyId} and viewer in (select decode(m, 'hex') from unnest(${marks}::text[]) m)) as seen`.execute(
      db,
    );
    const { views, seen } = rows[0]!;
    if (!person || seen || !offers.length || offers.some(({ sellerId }) => sellerId === person)) return views;
    viewers.set(`${propertyId}|${marks[0]}`, { propertyId, mark: marks[0]! });
    return views + 1;
  },
);

async function writeWaiting<T>(from: Map<string, T>, write: (taken: T[]) => Promise<unknown>) {
  if (!from.size) return;
  const taken = [...from];
  from.clear();
  await write(taken.map(([, one]) => one)).catch((error) => {
    for (const [key, one] of taken) if (from.size < MOST_WAITING) from.set(key, one);
    throw error;
  });
}

export const writeViews = (db: Db) =>
  Promise.all([
    // Ordered, so that two servers writing at once do not block each other for good.
    writeWaiting(waiting, (views) =>
      sql`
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
        on conflict (offer_id, day) do update set views = offer_day.views + excluded.views`.execute(db),
    ),
    writeWaiting(viewers, (seen) =>
      sql`
        select count_viewers(array_agg(id), array_agg(decode(mark, 'hex')))
        from unnest(${seen.map((one) => one.propertyId)}::uuid[], ${seen.map((one) => one.mark)}::text[]) as one(id, mark)`.execute(
        db,
      ),
    ),
  ]);
