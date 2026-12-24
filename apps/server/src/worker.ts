import { tick } from "./clock.ts";
import { connect, type Db } from "./db.ts";
import { env } from "./env.ts";
import { type Jobs, startJobs, stopJobs } from "./jobs.ts";
import { notify } from "./notify.ts";
import { processDocument, processMedia } from "./processing.ts";
import { stopReading } from "./read-text.ts";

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
    const toBuyer = message.senderId === message.sellerId;
    const readTo = toBuyer ? message.buyerReadTo : message.sellerReadTo;
    if (readTo >= sequence) return;
    await notify(
      trx,
      toBuyer ? message.buyerId : message.sellerId,
      "messages",
      "new_message",
      `unread:${conversationId}:${readTo}`,
      {
        conversationId,
      },
    );
  });
}

if (import.meta.main) {
  const db = connect(env.WORKER_DATABASE_URL, 6);
  const boss = await startJobs(env.WORKER_DATABASE_URL, true);
  /** The queue is asked once a second, so short jobs come many at a time. Every job may safely run twice. */
  const handle = <Name extends keyof Jobs>(name: Name, batchSize: number, work: (data: Jobs[Name]) => Promise<void>) =>
    boss.work<Jobs[Name]>(name, { localConcurrency: 2, batchSize, pollingIntervalSeconds: 1 }, async (jobs) => {
      for (const job of jobs) await work(job.data);
    });
  await handle("media.process", 1, ({ mediaId }) => processMedia(db, mediaId));
  await handle("document.process", 1, ({ documentId }) => processDocument(db, documentId));
  await handle("message.notify", 100, (data) => notifyMessage(db, data));
  await boss.schedule("clock", "* * * * *");
  await boss.work("clock", async () => tick(db, new Date().getMinutes() === 0));
  // Each failed task is logged and comes again with the clock. It must not stop the other jobs.
  await tick(db, true).catch(() => {});
  console.log("worker ready");

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await stopJobs();
    await stopReading();
    await db.destroy();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}
