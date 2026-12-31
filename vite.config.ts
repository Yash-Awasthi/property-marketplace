import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vite-plus";

const listen = (port: number) =>
  new Promise<Server | undefined>((done) => {
    const server = createServer()
      .once("error", () => done(undefined))
      .listen(port, "127.0.0.1", () => done(server));
  });

/**
 * The first port of a block stays held until this process ends, so no other run takes the block.
 * The blocks lie below the ports that Windows and Linux hand out: one of those, freed here and used later, can go to another program in between.
 */
async function ownPorts() {
  for (let first = 20_000; first < 32_000; first += 4) {
    const claim = await listen(first);
    if (!claim) continue;
    const ports = [first + 1, first + 2, first + 3];
    const held = await Promise.all(ports.map(listen));
    await Promise.all(held.map((server) => new Promise((done) => (server ? server.close(done) : done(undefined)))));
    if (held.every(Boolean)) {
      claim.unref();
      return ports.map(String);
    }
    claim.close();
  }
  throw new Error("No free ports for the tests between 20000 and 32000");
}
// Vitest reads this file several times in one process, and every reading must name the same database.
const kept = globalThis as { testRun?: { ports: Promise<string[]>; folder: string } };
kept.testRun ??= {
  ports: ownPorts(),
  folder: join(tmpdir(), `marketplace-test-${randomUUID()}`),
};
const [database, crashDatabase, crashApi] = (await kept.testRun.ports) as [string, string, string];
const folder = kept.testRun.folder;
// The global setup runs beside this file and does not see the settings of the tests.
process.env.TEST_DB_PORT = database;
process.env.TEST_FOLDER = folder;

const local = (user: string) => `postgres://${user}:dev-only@localhost:${database}/marketplace`;

export default defineConfig({
  // Biome runs its own rules after this (see biome.json), so a rule that both have is off here.
  lint: {
    plugins: ["typescript", "unicorn", "oxc", "react", "jsx-a11y"],
    categories: { correctness: "error" },
    options: { typeAware: true },
    rules: {
      // Biome checks these, and its exceptions are written in the code.
      "no-unused-vars": "off",
      "jsx-a11y/media-has-caption": "off",
      "jsx-a11y/no-autofocus": "off",
      "jsx-a11y/no-noninteractive-tabindex": "off",
      "jsx-a11y/prefer-tag-over-role": "off",
      "react/exhaustive-deps": "off",
      // Only for the React compiler, which is not used.
      "react/immutability": "off",
      "react/purity": "off",
      "react/refs": "off",
      "react/set-state-in-effect": "off",
      "jsx-a11y/no-noninteractive-element-interactions": "warn",
      "no-misleading-character-class": "warn",
      "unicorn/no-useless-spread": "warn",
      // A promise that nobody waits for is marked with void. Those in the code end in useAction, which shows what went wrong.
      "typescript/no-floating-promises": "error",
      // The other rules that read types only warn: their engine is a release candidate.
      "typescript/await-thenable": "warn",
      "typescript/no-array-delete": "warn",
      "typescript/no-base-to-string": "warn",
      "typescript/no-duplicate-type-constituents": "warn",
      "typescript/no-for-in-array": "warn",
      "typescript/no-implied-eval": "warn",
      "typescript/no-meaningless-void-operator": "warn",
      "typescript/no-misused-promises": ["warn", { checksVoidReturn: false }],
      "typescript/no-misused-spread": "warn",
      "typescript/no-redundant-type-constituents": "warn",
      "typescript/no-unsafe-unary-minus": "warn",
      "typescript/no-useless-default-assignment": "warn",
      "typescript/require-array-sort-compare": "warn",
      "typescript/restrict-template-expressions": "warn",
      "typescript/unbound-method": "warn",
    },
  },
  test: {
    // Pages and controls run in a browser, so these numbers leave them out.
    coverage: {
      include: ["apps/server/src/**/*.ts", "apps/web/lib/**/*.ts"],
      reporter: ["text-summary", "json-summary"],
      reportsDirectory: "test-results/coverage",
      // One part of the tests cannot reach them: `check.yml` puts the parts together first.
      thresholds: process.env.PART
        ? undefined
        : {
            "apps/server/src/**": { lines: 94, branches: 84 },
            "apps/web/lib/**": { lines: 49, branches: 49 },
          },
    },
    projects: [
      { test: { name: "scripts", root: "scripts", include: ["*.test.mjs"] } },
      {
        resolve: { alias: { "@": join(import.meta.dirname, "apps/web") } },
        test: {
          name: "web",
          root: "apps/web",
          include: ["**/*.test.{ts,tsx}"],
          exclude: ["**/node_modules/**", "e2e/**"],
        },
      },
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
          testTimeout: 60_000,
          hookTimeout: 90_000,
        },
      },
    ],
  },
});
