import { AsyncLocalStorage } from "node:async_hooks";
import {
  CompiledQuery,
  type DatabaseConnection,
  type Driver,
  PostgresDialect,
  type PostgresDialectConfig,
  PostgresDriver,
  type QueryResult,
  type TransactionSettings,
} from "kysely";

/** Whom a request acts for. Empty until the session is known, and for a visitor. */
interface Acting {
  accountId?: string;
}
const acting = new AsyncLocalStorage<Acting>();

/** Everything `work` starts, now or later, acts for the person that `actFor` names. */
export const asRequest = <T>(work: () => T): T => acting.run({}, work);

export function actFor(accountId: string | undefined): void {
  const store = acting.getStore();
  if (store) store.accountId = accountId;
}

const tell = (accountId: string) =>
  CompiledQuery.raw("select set_config('app.account_id', $1, true)", [accountId]) as CompiledQuery;

/**
 * Tells the database whom a query is for, so that its row rules hold for every query and not only
 * inside `asAccount`. The setting lasts for one transaction, because a pool gives the same connection
 * to others. A query outside of a transaction gets one of its own; a visitor's needs none.
 */
class ActingDriver extends PostgresDriver {
  #inside = new WeakSet<DatabaseConnection>();
  #ready = new WeakSet<DatabaseConnection>();

  override async acquireConnection(options?: Parameters<Driver["acquireConnection"]>[0]): Promise<DatabaseConnection> {
    const connection = await super.acquireConnection(options);
    if (this.#ready.has(connection)) return connection;
    this.#ready.add(connection);
    const run = connection.executeQuery.bind(connection);
    connection.executeQuery = async <R>(query: CompiledQuery, more?: Parameters<typeof run>[1]) => {
      const accountId = acting.getStore()?.accountId;
      if (!accountId || this.#inside.has(connection)) return run<R>(query, more);
      await run(CompiledQuery.raw("begin"), more);
      let result: QueryResult<R>;
      try {
        await run(tell(accountId), more);
        result = await run<R>(query, more);
      } catch (error) {
        await run(CompiledQuery.raw("rollback")).catch(() => {});
        throw error;
      }
      await run(CompiledQuery.raw("commit"));
      return result;
    };
    return connection;
  }

  override async beginTransaction(connection: DatabaseConnection, settings: TransactionSettings): Promise<void> {
    this.#inside.add(connection);
    await super.beginTransaction(connection, settings);
    const accountId = acting.getStore()?.accountId;
    if (accountId) await connection.executeQuery(tell(accountId));
  }

  override async commitTransaction(connection: DatabaseConnection): Promise<void> {
    try {
      await super.commitTransaction(connection);
    } finally {
      this.#inside.delete(connection);
    }
  }

  override async rollbackTransaction(connection: Parameters<PostgresDriver["rollbackTransaction"]>[0]): Promise<void> {
    try {
      await super.rollbackTransaction(connection);
    } finally {
      this.#inside.delete(connection);
    }
  }
}

export class ActingDialect extends PostgresDialect {
  #config: PostgresDialectConfig;

  constructor(config: PostgresDialectConfig) {
    super(config);
    this.#config = config;
  }

  override createDriver(): Driver {
    return new ActingDriver(this.#config);
  }
}
