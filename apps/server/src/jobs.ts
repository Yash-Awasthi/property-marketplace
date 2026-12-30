import { CompiledQuery } from "kysely";
import pg from "pg";
import { PgBoss } from "pg-boss";
import type { Trx } from "./db.ts";

export interface Jobs {
  /** Photos and drawings. */
  "media.process": { mediaId: string };
  /** Videos and 3D models, which can take long. */
  "video.process": { mediaId: string };
  "document.process": { documentId: string };
  /** The video of a local advert. */
  "advert.process": { videoId: string };
  "message.notify": { conversationId: string; sequence: number };
  /** Tells the website which kept pages are out of date, by the names it gave them. */
  "pages.refresh": { names: string[] };
  /** Asks the edge again to forget removed files. */
  "edge.purge": { addresses: string[] };
  /** Puts the files of a picture where its row says. Saved with every change that moves them. */
  "files.settle": { mediaId: string; addresses: string[] };
  /** Removes files and folders of rows that ended. Saved in the transaction that deletes the rows. */
  "files.remove": { files: string[] };
}

const usual = { retryLimit: 5, retryDelay: 5, retryBackoff: true, expireInSeconds: 300 };
/** A worker reports every few seconds that it still works, so a long job is not started twice. */
const long = { ...usual, expireInSeconds: 3600, heartbeatSeconds: 60 };
/** A removed file must soon be gone, so these come often and for long. */
const soon = { retryLimit: 100, retryDelay: 15, retryBackoff: false, expireInSeconds: 300 };
const QUEUES = {
  "edge.purge": soon,
  "files.settle": soon,
  "files.remove": soon,
  "media.process": long,
  "video.process": long,
  "document.process": long,
  "advert.process": long,
  "message.notify": usual,
  // A website server that does not answer is asked again for longer than it may keep a page.
  "pages.refresh": { retryLimit: 200, retryDelay: 2, retryBackoff: false, expireInSeconds: 60 },
};
const LARGE = new Set(["video", "video_360", "model_3d", "scan_3d"]);

/** The queue for a file of this kind, so that a long video never holds up photos. */
export const mediaJob = (kind: string) => (LARGE.has(kind) ? "video.process" : "media.process");
const quiet = { supervise: false, schedule: false, migrate: false, createSchema: false } as const;

/** Creates the job tables with the owner's rights. The programs only get to use them. */
export async function prepareJobs(ownerUrl: string): Promise<void> {
  const boss = new PgBoss({ connectionString: ownerUrl, max: 2, supervise: false, schedule: false });
  boss.on("error", (error) => console.error("jobs", error));
  await boss.start();
  if (!(await boss.getQueue("failed"))) await boss.createQueue("failed");
  for (const [name, options] of Object.entries(QUEUES)) {
    if (await boss.getQueue(name)) await boss.updateQueue(name, options);
    else await boss.createQueue(name, { ...options, deadLetter: "failed" });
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

/** A job for something that already happened and could not be finished. */
export async function sendLater<Name extends keyof Jobs>(name: Name, data: Jobs[Name]): Promise<void> {
  if (!boss) throw new Error("jobs are not started");
  await boss.send(name, data, { startAfter: 10 });
}

/** Saves a job in the caller's transaction: both are kept, or neither is. */
export async function enqueue<Name extends keyof Jobs>(
  trx: Trx,
  name: Name,
  data: Jobs[Name],
  { startAfter }: { startAfter?: number } = {},
): Promise<void> {
  if (!boss) throw new Error("jobs are not started");
  await boss.send(name, data, {
    ...(startAfter && { startAfter }),
    db: {
      executeSql: (text, values = []) => trx.executeQuery<Record<string, unknown>>(CompiledQuery.raw(text, values)),
    },
  });
}
