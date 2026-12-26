import { setTimeout as pause } from "node:timers/promises";
import { CamelCasePlugin, Kysely, type RawBuilder, sql, type Transaction } from "kysely";
import pg from "pg";
import { ActingDialect, asPerson, type Copy } from "./acting.ts";
import type { DB } from "./db-types.ts";

// Paise and counts stay far below the largest exact integer.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export type Db = Kysely<DB>;
export type Trx = Transaction<DB>;

export function connect(connectionString: string, max = 10, copy: Copy | null = null): Db {
  const pool = new pg.Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 5_000,
    // PgBouncer ignores these two, so behind it the logins carry the same limits (deploy/pgbouncer.ini).
    statement_timeout: 10_000,
    idle_in_transaction_session_timeout: 15_000,
  });
  pool.on("error", (error) => console.error("database connection lost", error.message));
  // A connection lost in the middle of a query says so twice: to the query, and here, where nobody listening ends the process.
  pool.on("connect", (client) => client.on("error", () => {}));
  return new Kysely<DB>({
    dialect: new ActingDialect({ pool }, copy),
    plugins: [new CamelCasePlugin({ maintainNestedObjectKeys: true })],
  });
}

/**
 * Runs work as one signed-in person. Row rules hide private chats and papers
 * unless this is set, and it lasts only for the transaction.
 */
export function asAccount<T>(db: Db, accountId: string | null, work: (trx: Trx) => Promise<T>): Promise<T> {
  return asPerson(accountId, () => retried(() => db.transaction().execute(work)));
}

/** A deadlock and a failed serialization: PostgreSQL ended the transaction, and the next one may pass. */
const ENDED = new Set(["40P01", "40001"]);

/** Runs a whole transaction again, three times at most. */
async function retried<T>(run: () => Promise<T>): Promise<T> {
  for (let again = 0; ; again++) {
    try {
      return await run();
    } catch (error) {
      if (again === 3 || !ENDED.has((error as { code?: string }).code ?? "")) throw error;
      await pause(10 + Math.random() * 90);
    }
  }
}

/** One transaction with more time than usual. For the worker only: deleting old data in groups, and counts that read every offer. */
export function slowly<T>(db: Db, work: (trx: Trx) => Promise<T>, seconds = 60): Promise<T> {
  return retried(() =>
    db.transaction().execute(async (trx) => {
      await sql`select set_config('statement_timeout', ${`${seconds}s`}, true)`.execute(trx);
      return work(trx);
    }),
  );
}

/** Makes others with the same key wait until this transaction ends. */
export const lock = (trx: Trx, key: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`.execute(trx);

/** The database clock, so several servers never disagree about the time. */
export const now = sql<Date>`now()`;
export { type RawBuilder, sql };
