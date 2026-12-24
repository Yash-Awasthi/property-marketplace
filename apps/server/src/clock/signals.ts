import { type Db, type RawBuilder, sql } from "../db.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

/** The last run that went well, so that what happened while the worker was away is looked at too. */
const SINCE = sql`coalesce((select ran_at from system_run where name = 'signals'), now())`;

/** Known cases are left out before the limit, or they would fill it for ever. */
const raise = (db: Db, found: RawBuilder<unknown>) =>
  sql`
    insert into fraud_signal (kind, account_id, offer_id, details, fingerprint)
    select * from (${found}) found
    where not exists (select 1 from fraud_signal s where s.fingerprint = found.fingerprint)
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(db);

/**
 * Finds unusual behaviour for a reviewer. Each case is written once, and nothing
 * is hidden or blocked by it, because an honest person can look the same.
 */
export async function findSignals(db: Db): Promise<void> {
  // Far below or above the middle price of the same kind of property in the same place.
  await raise(
    db,
    sql`
    select 'odd_price' as kind, o.seller_id as account_id, o.id as offer_id,
      jsonb_build_object('pricePaise', o.price_paise, 'usualPaise', round(l.median_paise_per_sqft * p.area_sqft)) as details,
      'odd_price|' || o.id || '|' || o.price_paise as fingerprint
    from offer o join property p on p.id = o.property_id
    join locality_price l on l.locality_id = p.locality_id and l.type = p.type and l.intent = o.intent
      and l.month = date_trunc('month', now() at time zone 'Asia/Kolkata')::date
      and l.record_count >= ${settings.trendMinimumRecords}
    where o.status = 'live' and o.price_paise / p.area_sqft not between l.median_paise_per_sqft * 0.4 and l.median_paise_per_sqft * 3`,
  );
  // The same words sent to many people in a day. Days are counted back from now.
  await raise(
    db,
    sql`
    select 'same_message' as kind, m.sender_id as account_id, null::uuid as offer_id,
      jsonb_build_object('chats', count(distinct m.conversation_id)) as details,
      'same_message|' || m.sender_id || '|' || md5(lower(m.body)) || '|' || (current_date - m.days_ago) as fingerprint
    from (
      select sender_id, conversation_id, body, floor(extract(epoch from now() - sent_at) / 86400)::int as days_ago
      from message where kind = 'text' and length(body) > 20 and sent_at > ${SINCE} - interval '1 day'
    ) m join conversation c on c.id = m.conversation_id
    where m.sender_id = c.seller_id
    group by m.sender_id, md5(lower(m.body)), m.days_ago having count(distinct m.conversation_id) >= 8`,
  );
  // One registration number or one paper used by two accounts.
  await raise(
    db,
    sql`
    select 'same_number' as kind, v.account_id, null::uuid as offer_id,
      jsonb_build_object('others', array_agg(distinct w.account_id)) as details,
      'same_number|' || v.kind || '|' || upper(v.reference) || '|' || v.account_id as fingerprint
    from verification v join verification w on w.kind = v.kind and upper(w.reference) = upper(v.reference) and w.account_id <> v.account_id
    where v.reference is not null and v.result in ('pending', 'passed') and v.created_at > ${SINCE} - interval '2 days'
    group by v.account_id, v.kind, upper(v.reference)`,
  );
  await raise(
    db,
    sql`
    select 'same_paper' as kind, d.account_id, null::uuid as offer_id,
      jsonb_build_object('others', array_agg(distinct e.account_id)) as details,
      'same_paper|' || encode(d.content_hash, 'hex') || '|' || d.account_id as fingerprint
    from document d join document e on e.content_hash = d.content_hash and e.account_id <> d.account_id and e.kind <> 'chat'
    where d.kind <> 'chat' and d.state = 'ready' and d.created_at > ${SINCE} - interval '2 days'
    group by d.account_id, d.content_hash`,
  );
}
