/** Which adverts a page shows, and what they cost: one person counts once a day, when they really see it. */
import type { FastifyRequest } from "fastify";
import { asSystem, bySystem } from "./acting.ts";
import { type Circle, cellOf, inside } from "./advert-area.ts";
import { videoOf } from "./advert-video.ts";
import { keyedHash, same } from "./crypto.ts";
import { type Db, sql } from "./db.ts";
import { AppError } from "./errors.ts";
import { today } from "./india.ts";
import { addressOf, today as dayName, limit } from "./limits.ts";
import { settings } from "./settings.ts";
import { isRobot } from "./views.ts";

const cost = sql`coalesce(c.view_paise, ${settings.adverts.viewPaise}::bigint)`;
const hasRoom = sql`(c.status = 'running' and now() between c.starts_at and c.ends_at
  and c.spent_paise + greatest(${cost}, coalesce(c.click_paise, 0)) <= c.budget_paise
  and (c.business_id is null or exists (select 1 from business b join account a on a.id = b.account_id
    where b.id = c.business_id and b.state = 'approved' and a.status = 'active'))
  and (c.daily_paise is null or greatest(${cost}, coalesce(c.click_paise, 0)) + coalesce((select d.spent_paise from campaign_day d
    where d.campaign_id = c.id and d.day = ${today}), 0) <= c.daily_paise))`;

/** Shows that a search of today gave this advert. */
const tokenOf = (id: string) => keyedHash(`advert|${dayName()}|${id}`).subarray(0, 16);

export interface LocalAdvert {
  id: string;
  headline: string;
  body: string;
  picture: string | null;
  video: { url: string; poster: string } | null;
  opens: string;
  business: string;
  category: string;
  token: string;
}

/** Adverts of businesses for one place, taking turns. Nothing is charged here. */
export const localAdverts = bySystem(async (db: Db, at: { latitude: number; longitude: number }) => {
  const { rows } = await sql<
    Omit<LocalAdvert, "token" | "video"> & {
      videoId: string | null;
      videoState: string | null;
      area: { circles: Circle[] };
    }
  >`
    select c.id, c.headline, c.body, c.picture, c.video_id, c.video_state, c.opens, c.area, b.name as business, b.category
    from campaign c join business b on b.id = c.business_id
    where c.business_id is not null and c.cells @> array[${cellOf(at)}::bigint] and ${hasRoom}
    order by random() limit 20`.execute(db);
  return rows
    .filter((row) => inside(row.area.circles, at))
    .slice(0, settings.localAdverts.shown)
    .map(
      ({ area: _, videoId, videoState, ...row }): LocalAdvert => ({
        ...row,
        video: videoOf({ videoId, videoState }),
        token: tokenOf(row.id).toString("hex"),
      }),
    );
});

/** So many paid views a day come from one part of a network, a /24 of IPv4 or a /48 of IPv6. */
const PAID_PER_NETWORK = 20;
const network = (request: FastifyRequest) => {
  const address = addressOf(request);
  return address.includes(":") ? address.split(":").slice(0, 3).join(":") : address.split(".").slice(0, 3).join(".");
};
/** Without the browser's name: a robot can change it for each load. */
const visitorOf = (who: string) => keyedHash(`advert-view|${dayName()}|${who}`);

/** True when it was counted and charged. A click counts apart from a view, each once a day for one person. */
export async function countAdvert(
  db: Db,
  request: FastifyRequest,
  id: string,
  token: string,
  what: "view" | "click" = "view",
): Promise<boolean> {
  const click = what === "click";
  const price = click ? sql`coalesce(c.click_paise, 0)` : cost;
  if (isRobot(request.headers["user-agent"]) || !same(tokenOf(id), Buffer.from(token, "hex"))) return false;
  const person = request.person?.id ?? null;
  const visitor = visitorOf(`${click ? "click|" : ""}${person ?? addressOf(request)}`);
  const counted = asSystem(() =>
    db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ cost: number }>`
        with open as (select c.id, ${price} as cost from campaign c
          where c.id = ${id} and ${hasRoom} and c.account_id is distinct from ${person}::uuid for update of c),
        fresh as (insert into campaign_view (campaign_id, day, visitor) select id, ${today}, ${visitor} from open
          on conflict do nothing returning campaign_id)
        update campaign c set spent_paise = c.spent_paise + open.cost
        from open join fresh on fresh.campaign_id = open.id where c.id = open.id
        returning open.cost::float8 as cost`.execute(trx);
      if (!rows[0]) return false;
      // Only what is charged counts, so the refusal takes the charge back with it.
      if (rows[0].cost > 0) await limit(trx, `advert-paid:${network(request)}`, PAID_PER_NETWORK, 86_400);
      await sql`insert into campaign_day (campaign_id, day, views, clicks, spent_paise)
        values (${id}, ${today}, ${click ? 0 : 1}, ${click ? 1 : 0}, ${rows[0].cost}::bigint)
        on conflict (campaign_id, day) do update set views = campaign_day.views + excluded.views,
          clicks = campaign_day.clicks + excluded.clicks,
          spent_paise = campaign_day.spent_paise + excluded.spent_paise`.execute(trx);
      return true;
    }),
  );
  return counted.catch((error) => {
    if (error instanceof AppError && error.code === "TOO_MANY") return false;
    throw error;
  });
}
