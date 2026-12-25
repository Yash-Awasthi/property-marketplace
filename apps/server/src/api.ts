import { buildApp } from "./app.ts";
import { connect } from "./db.ts";
import { env } from "./env.ts";
import { startJobs, stopJobs } from "./jobs.ts";
import { openCopy } from "./read-copy.ts";

const copy = env.READ_DATABASE_URL ? openCopy(env.READ_DATABASE_URL, 10) : null;
const db = connect(env.POOL_DATABASE_URL ?? env.DATABASE_URL, 10, copy);
await startJobs(env.DATABASE_URL);
const app = await buildApp(db);
await app.listen({ port: env.PORT, host: env.HOST });

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  // Finishes requests already running, so a restart never cuts one off.
  await app.close();
  await stopJobs();
  await db.destroy();
  await copy?.close();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
