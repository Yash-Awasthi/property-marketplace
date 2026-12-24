import { type Db, now, sql } from "../db.ts";
import { filters, search } from "../modules/search.ts";
import { notify } from "../notify.ts";
import { settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

/**
 * At most one alert for each saved search in its chosen period, for what was published since the last look and is
 * still offered. A new seller of a known property counts too.
 */
export async function sendSearchAlerts(db: Db): Promise<void> {
  const due = await db
    .selectFrom("savedSearch")
    .innerJoin("account", "account.id", "savedSearch.accountId")
    .where("account.status", "=", "active")
    .where("savedSearch.frequency", "!=", "off")
    .where(
      sql<boolean>`coalesce(saved_search.last_sent_at, saved_search.created_at) < now() - case saved_search.frequency when 'instant' then interval '1 minute' when 'daily' then interval '1 day' else interval '7 days' end`,
    )
    // No saved answer means no.
    .where(
      sql<boolean>`(select given from consent c where c.account_id = saved_search.account_id and c.purpose = 'alerts' order by recorded_at desc limit 1)`,
    )
    .select([
      "savedSearch.id",
      "savedSearch.accountId",
      "savedSearch.filters",
      "savedSearch.lastSentAt",
      sql<Date>`coalesce(saved_search.seen_until, saved_search.last_sent_at, saved_search.created_at)`.as("since"),
      // A publication that is being saved right now carries an earlier time, so the newest minute waits.
      sql<Date>`date_trunc('milliseconds', now() - interval '1 minute')`.as("until"),
    ])
    .orderBy(sql`saved_search.last_sent_at asc nulls first`)
    .limit(BATCH)
    .execute();
  for (const saved of due) {
    const input = filters.safeParse(saved.filters);
    const until = new Date(Math.max(saved.until.getTime(), saved.since.getTime()));
    const fresh = input.success
      ? await search(db, { ...input.data, sort: "newest" }, settings.searchMost, 0, [
          sql`o.published_at > ${saved.since}`,
          sql`o.published_at <= ${until}`,
        ])
      : [];
    await db.transaction().execute(async (trx) => {
      const mine = await trx
        .updateTable("savedSearch")
        .set({ lastSentAt: now, seenUntil: until })
        .where("id", "=", saved.id)
        // JavaScript keeps milliseconds and PostgreSQL microseconds, so plain equality never matches.
        .where(sql<boolean>`date_trunc('milliseconds', last_sent_at) is not distinct from ${saved.lastSentAt}`)
        .returning("id")
        .executeTakeFirst();
      if (mine && fresh.length) {
        await notify(trx, saved.accountId, "alerts", "search_match", `search:${saved.id}:${saved.since.getTime()}`, {
          searchId: saved.id,
          count: fresh.length,
        });
      }
    });
  }
}
