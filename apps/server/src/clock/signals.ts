import { type Db, sql } from "../db.ts";
import { BATCH } from "./shared.ts";

/**
 * Finds unusual behaviour for a reviewer. Each case is written once, and nothing
 * is hidden or blocked by it, because an honest person can look the same.
 */
export async function findSignals(db: Db): Promise<void> {
  // Far below or above the middle price of the same kind of property in the same place.
  await sql`
    insert into fraud_signal (kind, account_id, offer_id, details, fingerprint)
    select 'odd_price', o.seller_id, o.id,
      jsonb_build_object('pricePaise', o.price_paise, 'usualPaise', round(l.median_paise_per_sqft * p.area_sqft)),
      'odd_price|' || o.id || '|' || o.price_paise
    from offer o join property p on p.id = o.property_id
    join locality_price l on l.locality_id = p.locality_id and l.type = p.type and l.intent = o.intent
      and l.month = date_trunc('month', now() at time zone 'Asia/Kolkata')::date and l.record_count >= 10
    where o.status = 'live' and o.price_paise / p.area_sqft not between l.median_paise_per_sqft * 0.4 and l.median_paise_per_sqft * 3
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);
  // The same words sent to many people in a day.
  await sql`
    insert into fraud_signal (kind, account_id, details, fingerprint)
    select 'same_message', m.sender_id, jsonb_build_object('chats', count(distinct m.conversation_id)),
      'same_message|' || m.sender_id || '|' || md5(lower(m.body)) || '|' || current_date
    from message m join conversation c on c.id = m.conversation_id
    where m.kind = 'text' and m.sent_at > now() - interval '1 day' and length(m.body) > 20 and m.sender_id = c.seller_id
    group by m.sender_id, md5(lower(m.body)) having count(distinct m.conversation_id) >= 8
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);
  // One registration number or one paper used by two accounts.
  await sql`
    insert into fraud_signal (kind, account_id, details, fingerprint)
    select 'same_number', v.account_id, jsonb_build_object('others', array_agg(distinct w.account_id)),
      'same_number|' || v.kind || '|' || upper(v.reference) || '|' || v.account_id
    from verification v join verification w on w.kind = v.kind and upper(w.reference) = upper(v.reference) and w.account_id <> v.account_id
    where v.reference is not null and v.result in ('pending', 'passed') and v.created_at > now() - interval '2 days'
    group by v.account_id, v.kind, upper(v.reference)
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);
  await sql`
    insert into fraud_signal (kind, account_id, details, fingerprint)
    select 'same_paper', d.account_id, jsonb_build_object('others', array_agg(distinct e.account_id)),
      'same_paper|' || encode(d.content_hash, 'hex') || '|' || d.account_id
    from document d join document e on e.content_hash = d.content_hash and e.account_id <> d.account_id and e.kind <> 'chat'
    where d.kind <> 'chat' and d.state = 'ready' and d.created_at > now() - interval '2 days'
    group by d.account_id, d.content_hash
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);
}
