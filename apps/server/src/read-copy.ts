/**
 * Reads of public pages from a copy of the database. The copy follows the main one and can be a moment
 * behind, so it is left out while it is too far behind, and by everyone who has just changed something.
 */
import { PostgresDriver } from "kysely";
import pg from "pg";
import type { Copy } from "./acting.ts";
import { type Db, sql } from "./db.ts";
import { settings } from "./settings.ts";

/** Set by a change. While it lasts this browser reads from the main database, and so sees its own change. */
export const OWN_CHANGE = "own_change";

/** Pages that everybody sees and that only read. */
export const FROM_COPY = new Set(
  [
    "/home",
    "/localities/:id",
    "/localities/:id/listings",
    "/localities/:id/prices",
    "/localities/:id/reviews",
    "/prices",
    "/projects",
    "/projects/:id",
    "/properties/:id",
    "/properties/:id/distances",
    "/properties/:id/history",
    "/properties/:id/sellers",
    "/properties/:id/similar",
    "/search",
    "/search/facets",
    "/search/map",
    "/sellers/:id",
    "/sitemap",
    "/sitemap/:group",
  ].map((path) => `/v1${path}`),
);

const LOOK_MS = 5_000;

/** Seconds behind. A copy that has everything is not behind, however long ago the last change was. */
const BEHIND = `select case when not pg_is_in_recovery() or pg_last_wal_receive_lsn() = pg_last_wal_replay_lsn() then 0
  else coalesce(extract(epoch from now() - pg_last_xact_replay_timestamp()), 0) end::float8 as seconds`;

export function openCopy(
  connectionString: string,
  max: number,
): Copy & { look: () => Promise<void>; close: () => Promise<void> } {
  const pool = new pg.Pool({ connectionString, max, connectionTimeoutMillis: 1_000, statement_timeout: 10_000 });
  pool.on("error", () => failed());
  pool.on("connect", (client) => client.on("error", () => failed()));
  const driver = new PostgresDriver({ pool });
  let good = false;
  const failed = () => {
    if (good) console.warn("read copy: not used until it answers again");
    good = false;
  };
  const look = async () => {
    try {
      const { rows } = await pool.query<{ seconds: number }>(BEHIND);
      const seconds = rows[0]!.seconds;
      if (seconds > settings.readCopy.behindSeconds) return failed();
      if (!good) console.info("read copy: in use");
      good = true;
    } catch {
      failed();
    }
  };
  const started = driver.init();
  started.then(look, failed);
  const timer = setInterval(look, LOOK_MS);
  timer.unref();
  return {
    driver,
    usable: () => good,
    failed,
    look,
    close: async () => {
      clearInterval(timer);
      await pool.end();
    },
  };
}

/**
 * Waits until every copy has what the main database has now. The website reads a page again right after it
 * is told of a change, and would keep the old one if a copy still had it. Throws after a few seconds, so that
 * whoever has to tell it comes again.
 */
export async function copiesCaughtUp(db: Db): Promise<void> {
  const { rows } = await sql<{ here: string }>`select pg_current_wal_lsn()::text as here`.execute(db);
  const until = Date.now() + settings.readCopy.behindSeconds * 1000;
  while (Date.now() < until) {
    const { rows: late } = await sql<{ late: boolean }>`select exists (select 1 from copy_positions()
      where replay_lsn is null or replay_lsn < ${rows[0]!.here}::pg_lsn) as late`.execute(db);
    if (!late[0]!.late) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("a read copy is still behind");
}
