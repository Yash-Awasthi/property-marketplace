import { CompiledQuery } from "kysely";
import pg from "pg";
import { PgBoss } from "pg-boss";
import type { Trx } from "./db.ts";

export interface Jobs {
  "media.process": { mediaId: string };
  "document.process": { documentId: string };
  "message.notify": { conversationId: string; sequence: number };
}

const QUEUES = ["media.process", "document.process", "message.notify", "clock"] as const;
const quiet = { supervise: false, schedule: false, migrate: false, createSchema: false } as const;

/** Creates the job tables with the owner's rights. The programs only get to use them. */
export async function prepareJobs(ownerUrl: string): Promise<void> {
  const boss = new PgBoss({ connectionString: ownerUrl, max: 2, supervise: false, schedule: false });
  boss.on("error", (error) => console.error("jobs", error));
  await boss.start();
  const options = { retryLimit: 5, retryDelay: 5, retryBackoff: true, expireInSeconds: 300 };
  if (!(await boss.getQueue("failed"))) await boss.createQueue("failed");
  for (const name of QUEUES) {
    if (!(await boss.getQueue(name))) await boss.createQueue(name, { ...options, deadLetter: "failed" });
  }
  await boss.stop({ graceful: false });

  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await owner.query(`
    grant usage on schema pgboss to marketplace_app, marketplace_worker;
    grant select on all tables in schema pgboss to marketplace_app;
    grant insert on pgboss.job, pgboss.job_common to marketplace_app;
    grant insert, update, delete on pgboss.instance to marketplace_app;
    grant select, insert, update, delete on all tables in schema pgboss to marketplace_worker;
    grant usage on all sequences in schema pgboss to marketplace_app, marketplace_worker;
    grant execute on all functions in schema pgboss to marketplace_app, marketplace_worker;
  `);
  await owner.end();
}

let boss: PgBoss | undefined;

export async function startJobs(connectionString: string, worker = false): Promise<PgBoss> {
  boss = new PgBoss({
    connectionString,
    max: worker ? 4 : 1,
    ...quiet,
    supervise: worker,
    schedule: worker,
    // How soon jobs of a worker that died are noticed and given to another.
    superviseIntervalSeconds: 15,
    monitorIntervalSeconds: 15,
  });
  boss.on("error", (error) => console.error("jobs", error.message));
  await boss.start();
  return boss;
}

export async function stopJobs(): Promise<void> {
  await boss?.stop({ graceful: true, timeout: 20_000 });
  boss = undefined;
}

/** Saves a job in the caller's transaction: both are kept, or neither is. */
export async function enqueue<Name extends keyof Jobs>(trx: Trx, name: Name, data: Jobs[Name]): Promise<void> {
  if (!boss) throw new Error("jobs are not started");
  await boss.send(name, data, {
    db: {
      executeSql: (text, values = []) => trx.executeQuery<Record<string, unknown>>(CompiledQuery.raw(text, values)),
    },
  });
}
