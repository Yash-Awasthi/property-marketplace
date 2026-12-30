import { type Db, sql } from "../db.ts";
import { notify } from "../notify.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

/** Two weeks after a visit both sides are asked once whether it became a deal. Silence changes nothing. */
export async function askAboutDeals(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ id: string; sellerId: string; buyerId: string }>`
      insert into deal (offer_id, seller_id, conversation_id, buyer_id, reason)
      select distinct on (o.id, c.buyer_id) o.id, o.seller_id, c.id, c.buyer_id,
        case o.intent when 'sale' then 'sold' else 'let' end
      from visit v join conversation c on c.id = v.conversation_id join offer o on o.id = c.offer_id
        join account b on b.id = c.buyer_id
      where v.status = 'completed' and b.status = 'active' and o.seller_id <> c.buyer_id
        and not exists (select 1 from property p where p.id = o.property_id and p.type = 'pg')
        and v.starts_at between now() - make_interval(days => ${settings.dealAskDays} + 7) and now() - make_interval(days => ${settings.dealAskDays})
        -- One that is settled with somebody else asks nobody.
        and not exists (select 1 from deal d where d.offer_id = o.id and (d.buyer_id = c.buyer_id or d.confirmed_at is not null))
      limit ${BATCH}
      on conflict (offer_id, buyer_id) do nothing
      returning id, seller_id as "sellerId", buyer_id as "buyerId"`.execute(trx);
    for (const deal of rows) {
      for (const accountId of [deal.sellerId, deal.buyerId]) {
        await notify(trx, accountId, "offers", "deal_question", `deal:${deal.id}`, { dealId: deal.id, page: "deals" });
      }
    }
  });
}
