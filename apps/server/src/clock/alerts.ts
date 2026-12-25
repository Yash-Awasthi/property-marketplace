import { type Db, now, sql } from "../db.ts";
import { and, type Filters, newIn, rowConditions, savedFilters } from "../modules/search.ts";
import { notify } from "../notify.ts";
import { BATCH } from "./shared.ts";

/** An alert says "100" when there are at least so many. */
const MOST = 100;
/** The clock gives this task five minutes. */
const FOR_MS = 4 * 60_000;

/** How many properties that match were published in this time and are still offered. */
async function published(db: Db, input: Filters, since: Date, until: Date): Promise<number> {
  const where = [...rowConditions(input), ...newIn(input, since, until)];
  const { rows } = await sql<{ found: number }>`
    select count(*)::int as found from (select 1 from search_row s where ${and(where)} limit ${MOST}) t`.execute(db);
  return rows[0]!.found;
}

/** A saved search whose chosen period has passed. */
const period = sql`case saved_search.frequency when 'instant' then interval '1 minute' when 'daily' then interval '1 day' else interval '7 days' end`;
const WANTED = sql<boolean>`(select given from consent c where c.account_id = saved_search.account_id and c.purpose = 'alerts' order by recorded_at desc limit 1)`;

/** Saved searches that have waited an hour longer than their period. */
export async function lateSearches(db: Db): Promise<number> {
  const { rows } = await sql<{ n: number }>`
    select count(*)::int as n from saved_search join account on account.id = saved_search.account_id
    where account.status = 'active' and saved_search.frequency != 'off' and ${WANTED}
      and coalesce(saved_search.last_sent_at, saved_search.created_at) < now() - ${period} - interval '1 hour'`.execute(
    db,
  );
  return rows[0]!.n;
}

/**
 * At most one alert for each saved search in its chosen period, for what was published since the last look and is
 * still offered. A new seller of a known property counts too, when that offer meets the search.
 */
export async function sendSearchAlerts(db: Db): Promise<void> {
  const end = Date.now() + FOR_MS;
  let taken = BATCH;
  while (taken === BATCH && Date.now() < end) taken = await sendGroup(db);
}

async function sendGroup(db: Db): Promise<number> {
  const due = await db
    .selectFrom("savedSearch")
    .innerJoin("account", "account.id", "savedSearch.accountId")
    .where("account.status", "=", "active")
    .where("savedSearch.frequency", "!=", "off")
    .where(sql<boolean>`coalesce(saved_search.last_sent_at, saved_search.created_at) < now() - ${period}`)
    // No saved answer means no.
    .where(WANTED)
    .select([
      "savedSearch.id",
      "savedSearch.accountId",
      "savedSearch.filters",
      "savedSearch.lastSentAt",
      sql<Date>`coalesce(saved_search.seen_until, saved_search.last_sent_at, saved_search.created_at)`.as("since"),
      // A publication that is being saved right now carries an earlier time, so the newest minute waits. So does
      // everything since the oldest change that has no row yet.
      sql<Date>`date_trunc('milliseconds', least(now() - interval '1 minute',
        (select min(changed_at) from search_change) - interval '1 millisecond'))`.as("until"),
    ])
    .orderBy(sql`saved_search.last_sent_at asc nulls first`)
    .limit(BATCH)
    .execute();
  for (const saved of due) {
    const input = savedFilters(saved.filters);
    const until = new Date(Math.max(saved.until.getTime(), saved.since.getTime()));
    const count = input ? await published(db, input, saved.since, until) : 0;
    await db.transaction().execute(async (trx) => {
      const mine = await trx
        .updateTable("savedSearch")
        .set({ lastSentAt: now, seenUntil: until })
        .where("id", "=", saved.id)
        // JavaScript keeps milliseconds and PostgreSQL microseconds, so plain equality never matches.
        .where(sql<boolean>`date_trunc('milliseconds', last_sent_at) is not distinct from ${saved.lastSentAt}`)
        .returning("id")
        .executeTakeFirst();
      if (mine && count) {
        await notify(trx, saved.accountId, "alerts", "search_match", `search:${saved.id}:${saved.since.getTime()}`, {
          searchId: saved.id,
          count,
        });
      }
    });
  }
  return due.length;
}
