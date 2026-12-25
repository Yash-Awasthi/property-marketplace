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
}
const acting = new AsyncLocalStorage<Acting>();

/** Everything `work` starts, now or later, acts for the person that `actFor` names. */
export const asRequest = <T>(work: () => T): T => acting.run({}, work);

export function actFor(accountId: string | undefined): void {
  const store = acting.getStore();
  if (store) store.accountId = accountId;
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

/**
 * Tells the database whom each query is for, so that its row rules hold everywhere. The setting lasts
 * for one transaction, because a pool gives the same connection to others. A query outside of a
 * transaction gets one of its own; that of a visitor needs none.
 */
class ActingDriver extends PostgresDriver {
  /** What each connection inside a transaction was last told. */
  #told = new WeakMap<DatabaseConnection, string>();
  #ready = new WeakSet<DatabaseConnection>();

  override async acquireConnection(options?: Parameters<Driver["acquireConnection"]>[0]): Promise<DatabaseConnection> {
    const connection = await super.acquireConnection(options);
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
      const turn = last.then(mine, mine);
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

  constructor(config: PostgresDialectConfig) {
    super(config);
    this.#config = config;
  }

  override createDriver(): Driver {
    return new ActingDriver(this.#config);
  }
}
