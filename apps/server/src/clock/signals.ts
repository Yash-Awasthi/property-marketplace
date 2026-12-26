import { type Db, type RawBuilder, slowly, sql } from "../db.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

/** The last run that went well, so that what happened while the worker was away is looked at too. */
const SINCE = sql`coalesce((select ran_at from system_run where name = 'signals'), now())`;

const LINKED_SINCE = sql`coalesce((select ran_at from system_run where name = 'linked-accounts'), now())`;

/** Known cases are left out before the limit, or they would fill it for ever. */
const raise = (db: Db, found: RawBuilder<unknown>) =>
  slowly(
    db,
    (trx) =>
      sql`
    insert into fraud_signal (kind, account_id, offer_id, details, fingerprint)
    select * from (${found}) found
    where not exists (select 1 from fraud_signal s where s.fingerprint = found.fingerprint)
    limit ${BATCH}
    on conflict (fingerprint) do nothing`.execute(trx),
    120,
  );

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
  // The same words sent to many people on one day of the calendar in India, so that every run names the case alike.
  await raise(
    db,
    sql`
    select 'same_message' as kind, m.sender_id as account_id, null::uuid as offer_id,
      jsonb_build_object('chats', count(distinct m.conversation_id)) as details,
      'same_message|' || m.sender_id || '|' || md5(lower(m.body)) || '|' || m.day as fingerprint
    from (
      select sender_id, conversation_id, body, (sent_at at time zone 'Asia/Kolkata')::date as day
      from message where kind = 'text' and length(body) > 20
        and sent_at >= date_trunc('day', ${SINCE} - interval '1 day', 'Asia/Kolkata')
    ) m join conversation c on c.id = m.conversation_id
    where m.sender_id = c.seller_id
    group by m.sender_id, md5(lower(m.body)), m.day having count(distinct m.conversation_id) >= 8`,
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

type Fresh = (made: string, account: string) => RawBuilder<unknown>;

/**
 * Pairs of sellers who use the same picture or text for different properties. One that very many use is copied from
 * somewhere and links nobody. Otherwise the pairs would grow with the square of its sellers.
 */
const alike = (why: "picture" | "text", keys: RawBuilder<unknown>, uses: RawBuilder<unknown>, fresh: Fresh) => sql`
  select a, b, ${sql.lit(why)} from (
    with keys as materialized (${keys}), sellers as materialized (
      select keys.key, used.*, count(*) over (partition by keys.key) as many
      from keys cross join lateral (
        select seller_id, min(property_id::text) as first, max(property_id::text) as last,
          bool_or(${fresh("made", "seller_id")}) as fresh
        from (${uses} limit ${settings.linked[why].offers}) found group by seller_id) used
    )
    select x.seller_id as a, y.seller_id as b from sellers x join sellers y on y.key = x.key and y.seller_id <> x.seller_id
    where x.fresh and x.many < ${settings.linked[why].sellers}
      -- Not when both offer only one and the same property.
      and not (x.first = x.last and y.first = y.last and x.first = y.first)
  ) pairs`;

/**
 * What two accounts have in common, one row for each pair and reason. Papers, pictures, texts and owners'
 * contacts count only between different properties, because several sellers of one property share them rightly.
 */
const common = (fresh: Fresh) => sql`
  select v.account_id as a, w.account_id as b, 'identity' as why
  from verification v join verification w on w.supplier_reference = v.supplier_reference and w.account_id <> v.account_id
  where v.kind = 'identity' and w.kind = 'identity' and v.level is not null and w.level is not null
    and v.supplier_reference is not null and ${fresh("v.created_at", "v.account_id")}
  union
  select d.account_id, e.account_id, 'paper'
  from document d join document e on e.content_hash = d.content_hash and e.account_id <> d.account_id and e.kind <> 'chat'
  where d.kind <> 'chat' and d.content_hash is not null and ${fresh("d.created_at", "d.account_id")}
    -- Two brokers of one owner both hold the deed of that property.
    and not exists (select 1 from authority x join offer o on o.id = x.offer_id
      join offer q on q.property_id = o.property_id join authority y on y.offer_id = q.id
      where x.document_id = d.id and y.document_id = e.id)
  union
  ${alike(
    "picture",
    sql`select distinct m.sha256 as key from media m join offer o on o.id = m.offer_id
      where m.sha256 is not null and ${fresh("m.created_at", "o.seller_id")}`,
    sql`select q.seller_id, q.property_id, n.created_at as made from media n join offer q on q.id = n.offer_id
      where n.sha256 = keys.key`,
    fresh,
  )}
  union
  ${alike(
    "text",
    sql`select distinct md5(o.description) as key from offer o
      where length(o.description) >= 80 and ${fresh("o.updated_at", "o.seller_id")}`,
    sql`select seller_id, property_id, updated_at as made from offer q
      where md5(q.description) = keys.key and length(q.description) >= 80`,
    fresh,
  )}
  union
  select o.seller_id, q.seller_id, 'contact'
  from authority x join offer o on o.id = x.offer_id
    join authority y on y.owner_contact_hash = x.owner_contact_hash
    join offer q on q.id = y.offer_id and q.seller_id <> o.seller_id and q.property_id <> o.property_id
  where x.owner_contact_hash is not null and ${fresh("x.created_at", "o.seller_id")}
  union
  select x.account_id, y.account_id, 'device'
  from (select address, device, array_agg(distinct account_id) as people from security_event
    where kind = 'sign_in' and address is not null and device is not null and recorded_at > now() - interval '30 days'
    group by address, device having count(distinct account_id) between 2 and ${settings.linked.mostOnDevice}) shared
    cross join unnest(shared.people) as x(account_id) cross join unnest(shared.people) as y(account_id)
  where x.account_id <> y.account_id and ${fresh("now()", "x.account_id")}`;

/**
 * Accounts that may be one person, with a score and its reasons. Colleagues of one office are left out.
 * It only asks a reviewer to look: nothing is hidden, slowed or blocked by it.
 */
export async function findLinkedAccounts(db: Db): Promise<void> {
  const { rows: recent } = await slowly(
    db,
    (trx) =>
      sql<{ account: string }>`
    select distinct a as account from (${common((made) => sql`${sql.raw(made)} > ${LINKED_SINCE} - interval '2 days'`)}) seen`.execute(
        trx,
      ),
    120,
  );
  const accounts = recent.map(({ account }) => account);
  for (let from = 0; from < accounts.length; from += 2000) await linkAmong(db, accounts.slice(from, from + 2000));
}

async function linkAmong(db: Db, accounts: string[]): Promise<void> {
  const { weights, raise: least } = settings.linked;
  // Everything the new ones have in common with anybody, also what is older.
  const found = sql`
    select greatest(a, b) as newer, least(a, b) as older, array_agg(distinct why order by why) as reasons
    from (${common((_made, account) => sql`${sql.raw(account)} = any(${accounts}::uuid[])`)}) seen
    where not exists (select 1 from organisation_member m join organisation_member n on n.organisation_id = m.organisation_id
      where m.account_id = a and n.account_id = b)
    group by 1, 2`;
  const { rows } = await slowly(
    db,
    (trx) => sql<{ newer: string; older: string; reasons: (keyof typeof weights)[] }>`${found}`.execute(trx),
    120,
  );
  const cases = rows
    .map((row) => ({
      ...row,
      score: Math.min(
        100,
        row.reasons.reduce((sum, why) => sum + weights[why], 0),
      ),
    }))
    .filter(({ score, reasons }) => score >= least && (reasons.length > 1 || reasons[0] === "identity"))
    .map(({ newer, older, reasons, score }) => ({
      newer,
      pair: `linked|${older}|${newer}|`,
      fingerprint: `linked|${older}|${newer}|${reasons.join(",")}`,
      score,
      details: JSON.stringify({ others: [older], reasons }),
    }));
  if (!cases.length) return;
  const given = sql`jsonb_to_recordset(${JSON.stringify(cases)}::jsonb)
    as g(newer uuid, pair text, fingerprint text, score int, details text)`;
  // A pair that still waits gets the new reason instead of a second case.
  await sql`
    update fraud_signal s set fingerprint = g.fingerprint, score = g.score, details = g.details::jsonb
    from ${given} where s.kind = 'linked_accounts' and s.decided_at is null and starts_with(s.fingerprint, g.pair)
      and s.fingerprint <> g.fingerprint and not exists (select 1 from fraud_signal o where o.fingerprint = g.fingerprint)`.execute(
    db,
  );
  await sql`
    insert into fraud_signal (kind, account_id, details, fingerprint, score)
    select 'linked_accounts', g.newer, g.details::jsonb, g.fingerprint, g.score from ${given}
    where not exists (select 1 from fraud_signal s where s.kind = 'linked_accounts' and s.decided_at is null
      and starts_with(s.fingerprint, g.pair))
    order by g.score desc limit ${BATCH} on conflict (fingerprint) do nothing`.execute(db);
}
