import { type Db, sql } from "../db.ts";
import { endUnshown } from "../fee-orders.ts";
import { notify } from "../notify.ts";
import { askRefund } from "../payments.ts";
import { evaluateOffer } from "../publishing.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

const { graceDays, remindDays } = settings.fees;
const FOR_MS = 14 * 60_000;

/** The fee for listings: who hears of it, which listings wait for it, and what goes back by itself. */
export async function runFees(db: Db): Promise<void> {
  const end = Date.now() + FOR_MS;
  const all = async (group: () => Promise<number>) => {
    while ((await group()) === BATCH && Date.now() < end);
  };
  await all(() => tellSellers(db));
  await all(() => tellChanges(db));
  for (const [at, days] of remindDays.entries()) await all(() => remind(db, days, remindDays[at + 1] ?? 0));
  await all(() => settle(db));
  await all(() => giveBackRemoved(db));
}

const tell = async (db: Db, rows: { accountId: string; key: string }[], template: string, data: object) => {
  for (const { accountId, key } of rows) {
    await db.transaction().execute(async (trx) => {
      await notify(trx, accountId, "offers", template, key, { ...data });
      // Kept on the site whatever the seller has chosen: the terms promise it.
      await trx
        .insertInto("notification")
        .values({
          accountId,
          topic: "offers",
          template,
          channel: "site",
          dedupeKey: key,
          data: JSON.stringify(data),
          sentAt: new Date(),
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
  }
  return rows.length;
};

/** Everybody with an open listing hears of the first day at once. */
async function tellSellers(db: Db) {
  const { rows } = await sql<{ accountId: string; key: string }>`
    with start as (select 'fee-begins:' || to_char(fee_start() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as key where fee_start() > now())
    select o.seller_id as account_id, start.key from start, offer o
    where o.status in ('checking', 'live', 'paused')
      and not exists (select 1 from notification n where n.account_id = o.seller_id and n.dedupe_key = start.key)
    group by o.seller_id, start.key limit ${BATCH}`.execute(db);
  return tell(db, rows, "fee_begins", { page: "places" });
}

/** A price that rises waits for the notice that the terms promise. Those with an open listing of its kind hear of it. */
async function tellChanges(db: Db) {
  const { rows } = await sql<{ accountId: string; key: string }>`
    with recursive change as (
      select id, city_id, type, intent, from_paise, to_paise, case when active_from > now() then active_from else active_to end as at from fee_price
      where fee_start() is not null and (active_from > now() or active_to > now()) and (active_to is null or active_to > active_from)
    ), area as (
      select id as change_id, city_id as locality_id from change where city_id is not null
      union select a.change_id, l.id from area a join locality l on l.parent_id = a.locality_id
    ), told as (
      select o.seller_id as account_id, 'fee-changes:' || to_char(c.at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as key
      from change c join offer o on o.status in ('checking', 'live', 'paused') and (c.intent is null or o.intent = c.intent)
          and coalesce(o.price_paise, 0) >= c.from_paise and (c.to_paise is null or coalesce(o.price_paise, 0) < c.to_paise)
        join property p on p.id = o.property_id and (c.type is null or p.type = c.type)
          and (c.city_id is null or p.locality_id in (select locality_id from area where change_id = c.id))
    )
    select distinct account_id, key from told
    where not exists (select 1 from notification n where n.account_id = told.account_id and n.dedupe_key = told.key) limit ${BATCH}`.execute(
    db,
  );
  return tell(db, rows, "fee_changes", { page: "places" });
}

/** Before the end of the paid days, once for all places of a seller that end together. */
async function remind(db: Db, days: number, next: number) {
  const { rows } = await sql<{ accountId: string; key: string }>`
    select x.account_id, x.key from (
      select t.account_id, 'fee-ends:' || to_char(min(t.paid_until) at time zone 'Asia/Kolkata', 'YYYY-MM-DD') || ':' || ${days}::int as key
      from fee_place t join offer o on o.id = t.offer_id and o.status in ('checking', 'live', 'paused')
      where t.ended_at is null and t.stopped_at is null and fee_start() is not null
        and fee_costs(o.property_id, o.intent, o.price_paise, t.paid_until)
        and t.paid_until > now() + make_interval(days => ${next}::int) and t.paid_until <= now() + make_interval(days => ${days}::int)
      group by t.account_id) x
    where not exists (select 1 from notification n where n.account_id = x.account_id and n.dedupe_key = x.key)
    limit ${BATCH}`.execute(db);
  return tell(db, rows, "fee_ends", { days, page: "places" });
}

/** Hides what is not paid, and shows again what need not be paid any more, also when the fee was switched off. */
async function settle(db: Db) {
  const { rows } = await sql<{ id: string }>`
    select id from offer where status = 'live' and fee_start() <= now() and fee_due(id, ${graceDays}::int)
    union all select id from offer where status = 'paused' and closed_reason = 'unpaid' and not fee_due(id, ${graceDays}::int)
    limit ${BATCH}`.execute(db);
  for (const { id } of rows) await db.transaction().execute((trx) => evaluateOffer(trx, id));
  return rows.length;
}

/** A listing that was removed before it was ever shown costs nothing. */
async function giveBackRemoved(db: Db) {
  const { rows } = await sql<{ id: string }>`
    select t.id from fee_place t join offer o on o.id = t.offer_id and o.status = 'removed'
    where t.ended_at is null and t.started_at is null and t.days_waiting > 0 limit ${BATCH}`.execute(db);
  for (const { id } of rows) {
    await db.transaction().execute(async (trx) => {
      const back = await endUnshown(trx, id);
      for (const one of back)
        await askRefund(trx, one.paymentId, one.paise, "The listing was removed before it was shown");
    });
  }
  return rows.length;
}
