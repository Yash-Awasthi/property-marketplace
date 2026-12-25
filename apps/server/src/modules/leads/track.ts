/** What happens elsewhere and counts for the seller: chats, saves, visits and the time to answer. */
import { asSystem } from "../../acting.ts";
import { keyedHash } from "../../crypto.ts";
import { sql, type Trx } from "../../db.ts";
import { settings, switches } from "../../settings.ts";

/**
 * Sets each chat to what has happened in it: closed offer, a visit, an answer, or nothing yet.
 * A state that a person chose stays. Missing rows are made.
 */
export async function moveLeads(trx: Trx, conversationIds: string[]): Promise<void> {
  if (!conversationIds.length) return;
  await asSystem(() =>
    sql`insert into lead (conversation_id, state, closed_reason)
      select c.id, f.state, case when f.state = 'closed'
        then case when o.closed_reason in ('sold', 'let') then o.closed_reason else 'other' end end
      from conversation c join offer o on o.id = c.offer_id
      cross join lateral (select case
        when o.status = 'closed' then 'closed'
        when exists (select 1 from visit v where v.conversation_id = c.id) then 'visit'
        when exists (select 1 from message m where m.conversation_id = c.id
          and m.sender_id <> c.buyer_id and m.kind <> 'system') then 'answered'
        else 'new' end as state) f
      where c.id = any(${conversationIds}::uuid[])
      order by c.id
      on conflict (conversation_id) do update
        set state = excluded.state, closed_reason = excluded.closed_reason, changed_by = null, changed_at = now()
        where not lead.by_hand
          and (lead.state, lead.closed_reason) is distinct from (excluded.state, excluded.closed_reason)`.execute(trx),
  );
}

export async function moveLead(trx: Trx, conversationId: string): Promise<void> {
  if (switches.leads) await moveLeads(trx, [conversationId]);
}

/** Once for each person, offer and day, and never for the seller or somebody of their office. */
async function countOnce(trx: Trx, column: "saves" | "visits", personId: string, offers: ReturnType<typeof sql>) {
  const day = new Date().toISOString().slice(0, 10);
  const mark = keyedHash(`${column}|${day}|${personId}`);
  await sql`
    with fresh as (
      insert into offer_view (offer_id, visitor)
      select o.id, ${mark} from offer o
      where ${offers} and o.seller_id <> ${personId}
        and not exists (select 1 from organisation_member m
          where m.organisation_id = o.organisation_id and m.account_id = ${personId} and m.left_at is null)
      order by o.id
      on conflict do nothing
      returning offer_id
    )
    insert into offer_day (offer_id, ${sql.raw(column)})
    select offer_id, 1 from fresh order by offer_id
    on conflict (offer_id, day) do update set ${sql.raw(column)} = offer_day.${sql.raw(column)} + 1`.execute(trx);
}

export const countSave = (trx: Trx, personId: string, propertyId: string) =>
  countOnce(trx, "saves", personId, sql`o.property_id = ${propertyId} and o.status = 'live'`);

export const countVisit = (trx: Trx, buyerId: string, conversationId: string) =>
  countOnce(trx, "visits", buyerId, sql`o.id = (select offer_id from conversation where id = ${conversationId})`);

/** Minutes until the first answer of this seller, only when that is good. Otherwise null. */
export function answerTime(sellerId: unknown) {
  const { leastEnquiries, goodShare, goodMinutes } = settings.answers;
  if (!switches.leads) return sql<number | null>`null::int`;
  return sql<number | null>`(select s.middle_minutes from seller_answer s where s.account_id = ${sellerId}
    and s.first_messages >= ${leastEnquiries}::int and s.answered >= ${goodShare}::float8 * s.first_messages
    and s.middle_minutes <= ${goodMinutes}::int)`;
}
