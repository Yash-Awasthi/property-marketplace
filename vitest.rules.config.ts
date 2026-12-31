import { join } from "node:path";
import { defineConfig } from "vitest/config";

const at = (path: string) => join(import.meta.dirname, path);

/**
 * The tests of the rules alone: those that need no database, so that they can run again for each of the
 * thousands of small breaks that `pnpm test:breaks` makes in the code (see stryker.config.mjs).
 */
export default defineConfig({
  resolve: { alias: { "@": at("apps/web") } },
  test: {
    include: [
      "apps/web/lib/*.test.ts",
      "apps/server/test/rules/*.test.ts",
      "apps/server/test/{geo,hold-words,matching,night,payment-razorpay,rules,words}.test.ts",
      "apps/server/test/media/scan.test.ts",
      "apps/server/test/search/{place-finder,words}.test.ts",
    ],
    // These read data or the text of the code, which the breaks have changed.
    exclude: ["apps/web/lib/{area-outlines,copy,listing-facts,text}.test.ts"],
    env: {
      DATABASE_URL: "postgres://api:none@localhost:1/none",
      WORKER_DATABASE_URL: "postgres://worker:none@localhost:1/none",
      FILES_DIR: at("node_modules/.rules-files"),
      DEV_INBOX: "on",
      READ_PICTURES: "off",
      STAFF_PASSKEY: "off",
      PAYMENT_SECRET: "test-only-".repeat(4),
    },
  },
});
