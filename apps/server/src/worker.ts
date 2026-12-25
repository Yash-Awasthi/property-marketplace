import { TASKS, tick } from "./clock.ts";
import { connect, type Db } from "./db.ts";
import { env } from "./env.ts";
import { type Jobs, startJobs, stopJobs } from "./jobs.ts";
import { notify } from "./notify.ts";
import { processDocument, processMedia, readPhoto } from "./processing.ts";
import { refreshPages } from "./public-change.ts";
import { stopReading } from "./read-text.ts";
import { schedule } from "./schedule.ts";
import { switches } from "./settings.ts";
import { callEdge, settleFiles } from "./take-down.ts";

/** One notice until the person reads the chat, however many messages arrive. */
export async function notifyMessage(db: Db, { conversationId, sequence }: Jobs["message.notify"]): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const message = await trx
      .selectFrom("message")
      .innerJoin("conversation", "conversation.id", "message.conversationId")
      .where("message.conversationId", "=", conversationId)
      .where("message.sequence", "=", sequence)
      .select([
        "message.senderId",
        "conversation.buyerId",
        "conversation.sellerId",
        "conversation.buyerReadTo",
        "conversation.sellerReadTo",
      ])
      .executeTakeFirst();
    if (!message) return;
    // The seller's side can be a colleague in the office.
    const toBuyer = message.senderId !== message.buyerId;
    const readTo = toBuyer ? message.buyerReadTo : message.sellerReadTo;
    if (readTo >= sequence) return;
    await notify(
      trx,
      toBuyer ? message.buyerId : message.sellerId,
      "messages",
      // The first enquiry goes out at once by SMS or email. Later messages follow the person's choice.
      sequence === 1 && !toBuyer ? "enquiry_first" : "new_message",
      `unread:${conversationId}:${readTo}`,
      {
        conversationId,
      },
    );
  });
}

/** The queues that need much memory and time. */
const MEDIA: readonly (keyof Jobs)[] = ["media.process", "video.process", "photo.read", "document.process"];
export const handles = (part: typeof env.WORKER_PART, queue: keyof Jobs): boolean =>
  part === "all" || (part === "media") === MEDIA.includes(queue);

if (import.meta.main) {
  const db = connect(env.WORKER_POOL_DATABASE_URL ?? env.WORKER_DATABASE_URL, 12);
  const boss = await startJobs(env.WORKER_DATABASE_URL, true);
  /** The queue is asked once a second, so short jobs come many at a time. Every job may safely run twice. */
  const handle = <Name extends keyof Jobs>(
    name: Name,
    { together, batchSize = 1 }: { together: number; batchSize?: number },
    work: (data: Jobs[Name]) => Promise<void>,
  ) => {
    if (!handles(env.WORKER_PART, name)) return;
    const options = { localConcurrency: together, batchSize, pollingIntervalSeconds: 1 };
    return boss.work<Jobs[Name]>(name, options, async (jobs) => {
      for (const job of jobs) await work(job.data);
    });
  };
  await handle("media.process", { together: 2 }, ({ mediaId }) => processMedia(db, mediaId));
  await handle("video.process", { together: 1 }, ({ mediaId }) => processMedia(db, mediaId));
  await handle("photo.read", { together: 1 }, ({ mediaId }) => readPhoto(db, mediaId));
  await handle("document.process", { together: 1 }, ({ documentId }) => processDocument(db, documentId));
  await handle("message.notify", { together: 2, batchSize: 100 }, (data) => notifyMessage(db, data));
  await handle("edge.purge", { together: 1 }, ({ addresses }) => callEdge(addresses));
  await handle("files.settle", { together: 1 }, (data) => settleFiles(db, data));
  if (handles(env.WORKER_PART, "pages.refresh")) {
    // Waiting names go in one call.
    const options = { batchSize: 100, pollingIntervalSeconds: 1 };
    await boss.work<Jobs["pages.refresh"]>("pages.refresh", options, async (jobs) => {
      await refreshPages(
        db,
        jobs.flatMap((job) => job.data.names),
      );
    });
  }

  const clock = schedule(db, TASKS);
  let timer: NodeJS.Timeout | undefined;
  // Several clocks are safe: each run is claimed in the database (schedule.ts).
  if (env.WORKER_PART === "media") {
    // The clock runs in the other worker.
  } else if (switches.ownSchedules) {
    await boss.unschedule("clock");
    await clock.forgetOff();
    const look = () => clock.look().catch((error) => console.error("clock", (error as Error).message));
    await look();
    timer = setInterval(look, 1000);
  } else {
    await boss.schedule("clock", "* * * * *");
    await boss.work("clock", async () => tick(db, new Date().getMinutes() === 0));
    // Each failed task is logged and comes again with the clock. It must not stop the other jobs.
    await tick(db, true).catch(() => {});
  }
  console.log("worker ready");

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    await Promise.all([stopJobs(), Promise.race([clock.settled(), new Promise((done) => setTimeout(done, 20_000))])]);
    await stopReading();
    await db.destroy();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
