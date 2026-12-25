/** The chats of the seller's side as one list. */
import { type RawBuilder, sql, type Trx } from "../../db.ts";
import { sellsAs } from "../../office.ts";
import type { Cursor } from "../../pages.ts";

export interface Filters {
  state?: string;
  waits?: boolean;
  responsible?: string;
  after?: Cursor;
}

export interface Lead {
  id: string;
  state: string;
  byHand: boolean;
  closedReason: string | null;
  waits: boolean;
  since: Date;
  cursorAt: string;
  firstAt: Date;
  lastMessageAt: Date | null;
  buyerName: string;
  sellerId: string;
  sellerName: string;
  propertyId: string;
  typedAddress: string;
  type: string;
  intent: string;
  pricePaise: number | null;
  remindAt: Date | null;
  notes: number;
}

/** What this person sells or answers for. Nothing where they are the buyer. */
export const mine = (personId: string) =>
  sql<boolean>`${sellsAs("conversation", personId, "chat")} and conversation.buyer_id <> ${personId}`;

/**
 * Every chat with its state and whether the last word is the buyer's. `since` is when the
 * buyer began to wait, or else the newest message.
 */
function found(personId: string, responsible?: string): RawBuilder<unknown> {
  return sql`
    select c.*, case when c.waits then (
        select min(m.sent_at) from message m where m.conversation_id = c.id and m.sender_id = c.buyer_id
          and m.sequence > coalesce((select max(x.sequence) from message x
            where x.conversation_id = c.id and x.sender_id <> c.buyer_id), 0)
      ) else coalesce(c.last_message_at, c.created_at) end as since
    from (
      select conversation.id, conversation.seller_id, conversation.buyer_id, conversation.offer_id,
        conversation.created_at, conversation.last_message_at,
        coalesce(lead.state, 'new') as state, coalesce(lead.by_hand, false) as by_hand, lead.closed_reason,
        coalesce(lead.state, 'new') <> 'closed' and coalesce(conversation.buyer_id = (
          select m.sender_id from message m where m.conversation_id = conversation.id
          order by m.sequence desc limit 1), false) as waits
      from conversation left join lead on lead.conversation_id = conversation.id
      where ${mine(personId)} and ${responsible ? sql`conversation.seller_id = ${responsible}` : sql`true`}
    ) c`;
}

/** Oldest first, so that whoever waits longest is on top. */
export async function listLeads(trx: Trx, personId: string, size: number, filters: Filters): Promise<Lead[]> {
  const { state, waits, responsible, after } = filters;
  const where = [sql`true`];
  if (state) where.push(sql`f.state = ${state}`);
  if (waits) where.push(sql`f.waits`);
  if (after) where.push(sql`(f.since, f.id) > (${after.at}::timestamptz, ${after.id}::uuid)`);
  const { rows } = await sql<Lead>`
    select p.id, p.state, p.by_hand, p.closed_reason, p.waits, p.since, p.created_at as first_at,
      p.last_message_at, to_char(p.since at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor_at,
      buyer.display_name as buyer_name, p.seller_id, seller.display_name as seller_name,
      offer.property_id, property.typed_address, property.type, offer.intent, offer.price_paise,
      (select min(n.remind_at) from lead_note n where n.conversation_id = p.id and n.done_at is null) as remind_at,
      (select count(*)::int from lead_note n where n.conversation_id = p.id) as notes
    from (select * from (${found(personId, responsible)}) f
      where ${sql.join(where, sql` and `)} order by f.since, f.id limit ${size}) p
    join account buyer on buyer.id = p.buyer_id
    join account seller on seller.id = p.seller_id
    join offer on offer.id = p.offer_id
    join property on property.id = offer.property_id
    order by p.since, p.id`.execute(trx);
  return rows;
}

export async function countWaiting(trx: Trx, personId: string, responsible?: string): Promise<number> {
  const { rows } = await sql<{ n: number }>`
    select count(*)::int as n from (${found(personId, responsible)}) f where f.waits`.execute(trx);
  return rows[0]!.n;
}
