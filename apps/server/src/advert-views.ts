/** Which advert a search shows, and what it costs: one person counts once a day, when they really see it. */
import type { FastifyRequest } from "fastify";
import { asSystem, bySystem } from "./acting.ts";
import { keyedHash, same } from "./crypto.ts";
import { type Db, type RawBuilder, sql, type Trx } from "./db.ts";
import { AppError } from "./errors.ts";
import { addressOf, limit } from "./limits.ts";
import { notify } from "./notify.ts";
import { settings } from "./settings.ts";
import { isRobot } from "./views.ts";

const today = sql`(now() at time zone 'Asia/Kolkata')::date`;
const cost = sql`coalesce(c.view_paise, ${settings.adverts.viewPaise}::bigint)`;
/** The registration behind a project ends or is withdrawn while its advert runs. */
const registered = sql`(not c.is_project or exists (select 1 from verification v where v.id = c.rera_verification_id
  and v.result = 'passed' and v.revoked_at is null and (v.expires_at is null or v.expires_at > now())))`;
const hasRoom = sql`(c.status = 'running' and now() between c.starts_at and c.ends_at
  and c.spent_paise + ${cost} <= c.budget_paise
  and (c.daily_paise is null or ${cost} + coalesce((select d.spent_paise from campaign_day d
    where d.campaign_id = c.id and d.day = ${today}), 0) <= c.daily_paise))`;

const dayName = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
/** Shows that a search of today gave this advert. */
const tokenOf = (id: string) => keyedHash(`advert|${dayName()}|${id}`).subarray(0, 16);

interface Found {
  id: string;
  propertyId: string;
  pricePaise: number;
  typedAddress: string;
  advertiser: string;
}

/** One running advert that fits every filter of the search, or null. Nothing is charged here. */
export const pickAdvert = bySystem(chooseAdvert);
async function chooseAdvert(
  db: Db,
  matching: { from: RawBuilder<unknown>; where: RawBuilder<unknown>; localities: string[] | undefined },
) {
  const { from, where, localities = null } = matching;
  const { rows } = await sql<Found>`
    select c.id, p.id as property_id, o.price_paise, p.typed_address,
      coalesce((select g.name from organisation g where g.id = o.organisation_id), a.display_name) as advertiser
    from ${from} join campaign c on c.offer_id = o.id join account a on a.id = c.account_id
    where ${where} and ${hasRoom} and ${registered}
      and (${localities}::text[] is null or c.area -> 'localities' ?| ${localities}::text[])
    order by random() limit 1`.execute(db);
  const found = rows[0];
  if (!found) return null;
  // Why it is here: the advertiser asked for this place, or for this kind of search.
  return { ...found, label: "advert", why: localities ? "place" : "search", token: tokenOf(found.id).toString("hex") };
}

/** So many paid views a day come from one part of a network, a /24 of IPv4 or a /48 of IPv6. */
const PAID_PER_NETWORK = 20;
const network = (request: FastifyRequest) => {
  const address = addressOf(request);
  return address.includes(":") ? address.split(":").slice(0, 3).join(":") : address.split(".").slice(0, 3).join(".");
};
/** Without the browser's name: a robot can change it for each load. */
const visitorOf = (who: string) => keyedHash(`advert-view|${dayName()}|${who}`);

/** A first message about an offer counts for its advert, if the person saw that today. */
export const countContact = bySystem(async (trx: Trx, request: FastifyRequest, offerId: string) => {
  const seen = [request.person!.id, addressOf(request)].map(visitorOf);
  await sql`insert into campaign_day (campaign_id, day, views, spent_paise, contacts)
    select c.id, ${today}, 0, 0, 1 from campaign c where c.offer_id = ${offerId} and exists (
      select 1 from campaign_view v where v.campaign_id = c.id and v.day = ${today}
        and v.visitor in (${seen[0]}, ${seen[1]}))
    on conflict (campaign_id, day) do update set contacts = campaign_day.contacts + 1`.execute(trx);
});

/** True when it was counted and charged. */
export async function countAdvert(db: Db, request: FastifyRequest, id: string, token: string): Promise<boolean> {
  if (isRobot(request.headers["user-agent"]) || !same(tokenOf(id), Buffer.from(token, "hex"))) return false;
  const person = request.person?.id ?? null;
  const visitor = visitorOf(person ?? addressOf(request));
  const counted = asSystem(() =>
    db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ cost: number }>`
        with open as (select c.id, ${cost} as cost from campaign c
          where c.id = ${id} and ${hasRoom} and ${registered} and c.account_id is distinct from ${person}::uuid for update of c),
        fresh as (insert into campaign_view (campaign_id, day, visitor) select id, ${today}, ${visitor} from open
          on conflict do nothing returning campaign_id)
        update campaign c set spent_paise = c.spent_paise + open.cost
        from open join fresh on fresh.campaign_id = open.id where c.id = open.id
        returning open.cost::float8 as cost`.execute(trx);
      if (!rows[0]) return false;
      // Only what is charged counts, so the refusal takes the charge back with it.
      await limit(trx, `advert-paid:${network(request)}`, PAID_PER_NETWORK, 86_400);
      await sql`insert into campaign_day (campaign_id, day, views, spent_paise) values (${id}, ${today}, 1, ${rows[0].cost}::bigint)
        on conflict (campaign_id, day) do update set views = campaign_day.views + 1,
          spent_paise = campaign_day.spent_paise + excluded.spent_paise`.execute(trx);
      return true;
    }),
  );
  return counted.catch((error) => {
    if (error instanceof AppError && error.code === "TOO_MANY") return false;
    throw error;
  });
}

/** An advert whose registration has ended is not shown from that moment. This tells its owner. */
export async function stopUnregistered(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ id: string; accountId: string }>`
      update campaign c set status = 'paused', paused_reason = 'registration_ended'
      where c.status = 'running' and not ${registered} returning c.id, c.account_id`.execute(trx);
    for (const { id, accountId } of rows) {
      await notify(trx, accountId, "offers", "campaign_stopped", `campaign-rera:${id}:${dayName()}`, {
        reason: "registration_ended",
      });
    }
  });
}
