import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

const local = (user: string) => `postgres://${user}:dev-only@localhost:55441/marketplace`;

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
          env: {
            DATABASE_URL: local("api"),
            WORKER_DATABASE_URL: local("worker"),
            FILES_DIR: join(tmpdir(), "marketplace-test-files"),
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
