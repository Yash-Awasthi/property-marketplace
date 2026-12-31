/**
 * `pnpm test:breaks` breaks the rules of the product in thousands of small ways, one at a time, and runs their tests
 * against each. A break that no test notices is a hole in the tests, however many lines they run.
 */
import { readFileSync } from "node:fs";

const matching = "apps/server/src/matching.ts";
/** Below this line it asks the database, which these tests do without. */
const last = readFileSync(matching, "utf8")
  .split("\n")
  .findIndex((line) => line.startsWith("export async function"));

const server = (...names) => names.map((name) => `apps/server/src/${name}.ts`);
const web = (...names) => names.map((name) => `apps/web/lib/${name}.ts`);
/** About as many breaks in each. `PART=2/4` runs the second alone. */
const parts = [
  [...server("scan-file", "restriction"), ...web("paths", "compare", "recent")],
  [`${matching}:1-${last}`, ...server("pages"), ...web("calculators", "ring", "saved-notes")],
  [...server("geo", "words", "unkept-text"), ...web("format", "scale", "edits")],
  [...server("names", "payment-razorpay", "identity-number"), ...web("scan", "apart", "recent-searches", "commercial")],
];
const part = process.env.PART?.split("/")[0];

/**
 * @type {import("@stryker-mutator/api/core").PartialStrykerOptions}
 */
export default {
  testRunner: "vitest",
  // By its address, because pnpm keeps it where the tool does not look.
  plugins: [import.meta.resolve("@stryker-mutator/vitest-runner")],
  vitest: { configFile: "vitest.rules.config.ts", related: false },
  mutate: part ? parts[part - 1] : parts.flat(),
  // Texts for people are read by people. And a function that is gone is made before a test runs, so its break comes too late.
  mutator: { excludedMutations: ["StringLiteral", "ArrowFunction"] },
  ignorePatterns: ["/.data", "/docs", "/deploy", "**/dist", "**/test-results", "**/.astro", "/apps/web/e2e"],
  coverageAnalysis: "perTest",
  ignoreStatic: true,
  incremental: true,
  incrementalFile: "node_modules/.stryker/incremental.json",
  tempDirName: "node_modules/.stryker/tmp",
  reporters: ["clear-text", "json"],
  jsonReporter: { fileName: "test-results/breaks.json" },
  clearTextReporter: { logTests: false, reportTests: false, reportMutants: false, allowColor: false },
  thresholds: { high: 95, low: 90, break: 88 },
};
