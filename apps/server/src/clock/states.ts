import { type Db, slowly, sql, type Trx } from "../db.ts";
import { notify } from "../notify.ts";
import { evaluateOffer } from "../publishing.ts";

const GROUP = 500;

/** The rule set that counts today, one for each state. */
const current = sql`(select distinct on (state_code) id, state_code, open_to_public, applied_at, applied_upto
  from state_rule_set where effective_from <= (now() at time zone 'Asia/Kolkata')::date
  order by state_code, version desc)`;

/** Each offer in a transaction of its own, so one that fails holds nothing else up. */
async function decideAgain(db: Db, offers: { id: string }[], failures: unknown[]) {
  for (const { id } of offers) {
    try {
      await db.transaction().execute((trx) => evaluateOffer(trx, id));
    } catch (error) {
      failures.push(error);
    }
  }
}

/**
 * Pauses the live offers of a closed state and brings back those it paused. The rows
 * themselves say what is left to do, so a failed one is tried again.
 */
async function followOpening(db: Db, failures: unknown[]) {
  const { rows: states } = await sql<{ stateCode: string; open: boolean }>`
    select state_code, open_to_public as open from ${current} c`.execute(db);
  const codes = (open: boolean) => states.filter((state) => state.open === open).map((state) => state.stateCode);
  const closed = codes(false);
  if (closed.length) {
    // All of them before the limit: usually none is left, and a plan made for the first few would read every offer.
    const { rows } = await slowly(db, (trx) =>
      sql<{ id: string }>`
      with left_open as materialized (
        select o.id from property p join offer o on o.property_id = p.id and o.status = 'live'
        where p.state_code = any(${closed}::text[]))
      select id from left_open order by id limit ${GROUP}`.execute(trx),
    );
    await decideAgain(db, rows, failures);
  }
  const { rows } = await sql<{ id: string }>`
    select o.id from offer o
    join property p on p.id = o.property_id
    join account a on a.id = o.seller_id
    where o.status = 'paused' and o.closed_reason = 'state_closed' and p.state_code = any(${codes(true)}::text[])
      and a.status = 'active' and a.delete_after is null
    order by o.id limit ${GROUP}`.execute(db);
  await decideAgain(db, rows, failures);
}
/** After a new version starts, the offers it may move are checked again, a group at a time. */
async function checkNewRules(db: Db, failures: unknown[]) {
  const { rows: sets } = await sql<{ id: string; stateCode: string; appliedUpto: string | null }>`
    select id, state_code, applied_upto from ${current} c where applied_at is null`.execute(db);
  for (const set of sets) {
    const { rows } = await sql<{ id: string }>`
      select o.id from offer o join property p on p.id = o.property_id
      where p.state_code = ${set.stateCode} and o.status in ('checking', 'live')
        and (${set.appliedUpto}::uuid is null or o.id > ${set.appliedUpto}::uuid)
      order by o.id limit ${GROUP}`.execute(db);
    await decideAgain(db, rows, failures);
    await sql`update state_rule_set set applied_upto = ${rows.at(-1)?.id ?? set.appliedUpto}::uuid,
      applied_at = case when ${rows.length < GROUP} then now() end where id = ${set.id}::uuid`.execute(db);
  }
}

/** Everybody who asked about a state that is open is told once, and then forgotten. */
async function tellInterested(trx: Trx) {
  const { rows } = await sql<{ accountId: string; setId: string }>`
    with due as (
      select i.account_id, i.state_code, c.id as set_id from state_interest i
      join ${current} c on c.state_code = i.state_code
      where c.open_to_public limit ${GROUP} for update of i skip locked)
    delete from state_interest i using due
    where i.account_id = due.account_id and i.state_code = due.state_code
    returning i.account_id, due.set_id`.execute(trx);
  for (const { accountId, setId } of rows) {
    await notify(trx, accountId, "offers", "state_opened", `state_opened:${setId}`);
  }
}

export async function applyStateRules(db: Db): Promise<void> {
  const failures: unknown[] = [];
  await followOpening(db, failures);
  await checkNewRules(db, failures);
  await db.transaction().execute(tellInterested);
  if (failures.length) throw new AggregateError(failures, `${failures.length} offers were not decided again`);
}
