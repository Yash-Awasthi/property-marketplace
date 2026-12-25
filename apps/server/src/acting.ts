/**
 * Says to the database whom each query is for, so that its row rules hold everywhere. The driver at the end of
 * this file does it with a setting that lasts for one transaction, because a pool hands a connection to the
 * next request as it is. A query outside of a transaction therefore gets one of its own.
 *
 * `asSystem` sets the rules aside. It is right where work needs rows of others by its nature: telling the other
 * side, counting checks, the jobs of the clock. It is wrong for anything whose result goes to a person as it
 * is, and as a way around a rule that refuses: then the rule or the query is at fault. Keep it around the one
 * query that needs it, not around a whole request.
 */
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

/** Whom a query is for. Empty for a visitor and until the session of a request is known. */
interface Acting {
  accountId?: string;
  system?: boolean;
  /** Reads may come from a copy that can be a moment behind. */
  copy?: boolean;
}
const acting = new AsyncLocalStorage<Acting>();

/** Everything `work` starts, now or later, acts for the person that `actFor` names. */
export const asRequest = <T>(work: () => T): T => acting.run({}, work);

export function actFor(accountId: string | undefined): void {
  const store = acting.getStore();
  if (store) store.accountId = accountId;
}

/** From here on this request may read from a copy of the database. */
export function readFromCopy(): void {
  const store = acting.getStore();
  if (store) store.copy = true;
}

export const asPerson = <T>(accountId: string | null, work: () => T): T =>
  acting.run({ accountId: accountId ?? undefined }, work);

/**
 * Lets `work` read and change rows of others. Only for work that needs them by its nature, such as
 * telling the other side something or counting the checks of a seller. What it returns is not
 * guarded by the row rules, so it must not go to a person as it is.
 */
export const asSystem = <T>(work: () => T): T => acting.run({ ...acting.getStore(), system: true }, work);

/** The same for a whole function. */
export const bySystem =
  <A extends unknown[], R>(work: (...values: A) => R) =>
  (...values: A): R =>
    asSystem(() => work(...values));

const UUID = /^[0-9a-f-]{36}$/;

/** What the database must know, as the text of a query. Ids come from the database, and nothing else passes. */
function telling(): string {
  const { accountId = "", system = false } = acting.getStore() ?? {};
  if (accountId && !UUID.test(accountId)) throw new Error("not an account id");
  return `set local app.account_id = '${accountId}'; set local app.system = '${system ? "on" : ""}'`;
}
const NOBODY = asRequest(telling);

const say = (text: string) => CompiledQuery.raw(text);

const READ_ONLY = "25006";
/** A change on a copy, a query that the copy gave up to follow the main database, or a lost connection. */
const beyondCopy = (error: unknown) => {
  const { code = "" } = error as { code?: string };
  return code === READ_ONLY || code === "40001" || /^(08|57P|ECONN|EPIPE)/.test(code) || !code;
};

/** A second place to read from. */
export interface Copy {
  driver: PostgresDriver;
  usable: () => boolean;
  failed: () => void;
}

/**
 * Tells the database whom each query is for, so that its row rules hold everywhere. The setting lasts
 * for one transaction, because a pool gives the same connection to others. A query outside of a
 * transaction gets one of its own; that of a visitor needs none.
 */
class ActingDriver extends PostgresDriver {
  /** What each connection inside a transaction was last told. */
  #told = new WeakMap<DatabaseConnection, string>();
  #ready = new WeakSet<DatabaseConnection>();

  #copy: Copy | null;

  constructor(config: PostgresDialectConfig, copy: Copy | null) {
    super(config);
    this.#copy = copy;
  }

  override async acquireConnection(options?: Parameters<Driver["acquireConnection"]>[0]): Promise<DatabaseConnection> {
    if (this.#copy?.usable() && acting.getStore()?.copy) {
      const connection = await this.#copy.driver.acquireConnection(options).catch(() => null);
      if (connection) return this.#prepare(connection, true);
      this.#copy.failed();
    }
    return this.#prepare(await super.acquireConnection(options), false);
  }

  /** What a copy cannot do, or did not finish because it went away, the main database does. */
  async #onMain<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    const connection = await super.acquireConnection();
    this.#prepare(connection, false);
    try {
      return await connection.executeQuery<R>(query);
    } finally {
      await super.releaseConnection(connection as Parameters<PostgresDriver["releaseConnection"]>[0]);
    }
  }

  #prepare(connection: DatabaseConnection, isCopy: boolean): DatabaseConnection {
    if (this.#ready.has(connection)) return connection;
    this.#ready.add(connection);
    const run = connection.executeQuery.bind(connection);
    let last: Promise<unknown> = Promise.resolve();
    connection.executeQuery = <R>(query: CompiledQuery, more?: Parameters<typeof run>[1]) => {
      const words = telling();
      const mine = async (): Promise<QueryResult<R>> => {
        const told = this.#told.get(connection);
        if (told !== undefined) {
          if (told !== words) {
            await run(say(words));
            this.#told.set(connection, words);
          }
          return run<R>(query, more);
        }
        if (words === NOBODY) return run<R>(query, more);
        try {
          await run(say(`begin; ${words}`));
          const result = await run<R>(query, more);
          await run(say("commit"));
          return result;
        } catch (error) {
          await run(say("rollback")).catch(() => {});
          throw error;
        }
      };
      // Queries that are started together on one connection would change each other's words.
      const safe = async (): Promise<QueryResult<R>> => {
        try {
          return await mine();
        } catch (error) {
          // Inside a transaction the first words are lost with it, so the caller hears of it.
          if (!isCopy || this.#told.has(connection) || !beyondCopy(error)) throw error;
          if ((error as { code?: string }).code !== READ_ONLY) this.#copy?.failed();
          return this.#onMain<R>(query);
        }
      };
      const turn = last.then(safe, safe);
      last = turn.catch(() => {});
      return turn;
    };
    return connection;
  }

  override async beginTransaction(connection: DatabaseConnection, settings: TransactionSettings): Promise<void> {
    try {
      this.#leaveAsIs(connection);
      await super.beginTransaction(connection, settings);
      this.#told.set(connection, NOBODY);
    } catch (error) {
      this.#told.delete(connection);
      throw error;
    }
  }

  /** The next command of this moment goes out alone. A failed transaction accepts nothing but its end. */
  #leaveAsIs(connection: DatabaseConnection): void {
    this.#told.set(connection, telling());
  }

  override async commitTransaction(connection: DatabaseConnection): Promise<void> {
    try {
      this.#leaveAsIs(connection);
      await super.commitTransaction(connection);
    } finally {
      this.#told.delete(connection);
    }
  }

  override async rollbackTransaction(connection: Parameters<PostgresDriver["rollbackTransaction"]>[0]): Promise<void> {
    try {
      this.#leaveAsIs(connection);
      await super.rollbackTransaction(connection);
    } finally {
      this.#told.delete(connection);
    }
  }

  override async rollbackToSavepoint(...values: Parameters<PostgresDriver["rollbackToSavepoint"]>): Promise<void> {
    this.#leaveAsIs(values[0]);
    await super.rollbackToSavepoint(...values);
    // The database went back to the words of that moment.
    this.#told.set(values[0], "");
  }
}

export class ActingDialect extends PostgresDialect {
  #config: PostgresDialectConfig;
  #copy: Copy | null;

  constructor(config: PostgresDialectConfig, copy: Copy | null = null) {
    super(config);
    this.#config = config;
    this.#copy = copy;
  }

  override createDriver(): Driver {
    return new ActingDriver(this.#config, this.#copy);
  }
}
