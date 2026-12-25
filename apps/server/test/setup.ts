import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { startLocal } from "../src/local-postgres.ts";

/** Chosen for each run by vitest.config.ts, so two runs never meet. */
export const PORT = Number(process.env.TEST_DB_PORT);
/** Made for each test file by own-database.ts. */
export const DATABASE = process.env.TEST_DATABASE!;

/** Starts one real, throwaway PostgreSQL for the whole test run. */
export default async function setup() {
  const folder = process.env.TEST_FOLDER!;
  await mkdir(folder, { recursive: true });
  const remove = () =>
    rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((error) =>
      console.error(`Remove ${folder} by hand: ${error}`),
    );
  try {
    const { server } = await startLocal(join(folder, "pg"), PORT, false);
    return async () => {
      try {
        await server.stop();
      } finally {
        await remove();
      }
    };
  } catch (error) {
    await remove();
    throw error;
  }
}
