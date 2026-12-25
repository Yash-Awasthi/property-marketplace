import { randomUUID } from "node:crypto";
import { type AddressInfo, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

/** All are held open together, so no two are the same. */
async function freePorts(count: number) {
  const held = await Promise.all(
    Array.from({ length: count }, () => {
      const server = createServer();
      return new Promise<Server>((done) => server.listen(0, "127.0.0.1", () => done(server)));
    }),
  );
  const ports = held.map((server) => String((server.address() as AddressInfo).port));
  await Promise.all(held.map((server) => new Promise((done) => server.close(done))));
  return ports;
}

// Vitest reads this file several times in one process, and every reading must name the same database.
const kept = globalThis as { testRun?: { ports: Promise<string[]>; folder: string } };
kept.testRun ??= {
  ports: freePorts(3),
  folder: join(tmpdir(), `marketplace-test-${randomUUID()}`),
};
const [database, crashDatabase, crashApi] = (await kept.testRun.ports) as [string, string, string];
const folder = kept.testRun.folder;
// The global setup runs beside this file and does not see the settings of the tests.
process.env.TEST_DB_PORT = database;
process.env.TEST_FOLDER = folder;

const local = (user: string) => `postgres://${user}:dev-only@localhost:${database}/marketplace`;

export default defineConfig({
  test: {
    projects: [
      { test: { name: "web", root: "apps/web", include: ["**/*.test.ts"], exclude: ["**/node_modules/**", "e2e/**"] } },
      {
        test: {
          name: "server",
          root: "apps/server",
          include: ["test/**/*.test.ts"],
          globalSetup: "test/setup.ts",
          setupFiles: ["test/own-database.ts"],
          env: {
            DATABASE_URL: local("api"),
            WORKER_DATABASE_URL: local("worker"),
            TEST_DB_PORT: database,
            TEST_CRASH_DB_PORT: crashDatabase,
            TEST_CRASH_API_PORT: crashApi,
            FILES_DIR: join(folder, "files"),
            DEV_INBOX: "on",
            // All test files share one day.
            SMS_PER_DAY: "50000",
            READ_PICTURES: "off",
            STAFF_PASSKEY: "off",
            METRICS_TOKEN: "test-only-metrics-token-0000",
            PAYMENT_SECRET: "test-only-".repeat(4),
          },
          testTimeout: 20_000,
          hookTimeout: 40_000,
        },
      },
    ],
  },
});
