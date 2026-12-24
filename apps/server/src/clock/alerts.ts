import { type Db, now, sql } from "../db.ts";
import { filters, search } from "../modules/search.ts";
import { notify } from "../notify.ts";
import { BATCH } from "./shared.ts";

/** At most one alert for each saved search in its chosen period, and only for what is still offered. */
export async function sendSearchAlerts(db: Db): Promise<void> {
  const due = await db
    .selectFrom("savedSearch")
    .innerJoin("account", "account.id", "savedSearch.accountId")
    .where("account.status", "=", "active")
    .where("savedSearch.frequency", "!=", "off")
    .where(
      sql<boolean>`saved_search.last_sent_at < now() - case saved_search.frequency when 'instant' then interval '1 minute' when 'daily' then interval '1 day' else interval '7 days' end`,
    )
    .where(
      sql<boolean>`coalesce((select given from consent c where c.account_id = saved_search.account_id and c.purpose = 'alerts' order by recorded_at desc limit 1), true)`,
    )
    .select(["savedSearch.id", "savedSearch.accountId", "savedSearch.filters", "savedSearch.lastSentAt"])
    .limit(BATCH)
    .execute();
  for (const saved of due) {
    const input = filters.safeParse(saved.filters);
    if (!input.success) continue;
    const newest = await search(db, { ...input.data, sort: "newest" }, 20, 0);
    const fresh = newest.filter((item) => item.published > saved.lastSentAt!);
    await db.transaction().execute(async (trx) => {
      const mine = await trx
        .updateTable("savedSearch")
        .set({ lastSentAt: now })
        .where("id", "=", saved.id)
        // JavaScript keeps milliseconds and PostgreSQL microseconds, so plain equality never matches.
        .where(sql<Date>`date_trunc('milliseconds', last_sent_at)`, "=", saved.lastSentAt!)
        .returning("id")
        .executeTakeFirst();
      if (mine && fresh.length) {
        await notify(
          trx,
          saved.accountId,
          "alerts",
          "search_match",
          `search:${saved.id}:${saved.lastSentAt!.getTime()}`,
          {
            searchId: saved.id,
            count: fresh.length,
          },
        );
      }
    });
  }
}
