import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startLocal } from "../src/local-postgres.ts";

export const PORT = 55441;

/** Starts one real, throwaway PostgreSQL for the whole test run. */
export default async function setup() {
  const folder = await mkdtemp(join(tmpdir(), "marketplace-test-"));
  const { server } = await startLocal(join(folder, "pg"), PORT, false);
  return async () => {
    await server.stop();
    await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  };
}
