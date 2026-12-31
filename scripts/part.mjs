/**
 * Splits the test files into parts that take about the same time, one for each machine.
 *
 *   node scripts/part.mjs unit 2/4                      the files of the second of four parts
 *   node scripts/part.mjs browser 2/8
 *   node scripts/part.mjs --record <report.json> ...    keeps the times of whole runs (reporter "json" of either runner)
 *
 * The files come from the folders and the times only decide where each goes, so an old time makes a part slower
 * and never leaves a test out.
 */
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const TIMES = join(root, "scripts/test-times.json");
/** Seconds for a file that is new. */
const UNKNOWN = 5;

const FOLDERS = {
  unit: { from: ".", files: ["apps/server/test/**/*.test.ts", "apps/web/**/*.test.{ts,tsx}", "scripts/*.test.mjs"] },
  browser: { from: "apps/web", files: ["e2e/**/*.spec.ts"] },
};

export function filesOf(kind) {
  const { from, files } = FOLDERS[kind];
  return globSync(files, { cwd: join(root, from), exclude: (path) => /node_modules|dist/.test(path) })
    .map((path) => path.replaceAll("\\", "/"))
    .sort();
}

/** The longest file first, each into the part that has the least to do. */
export function split(files, count, times) {
  const time = (file) => times[file] ?? UNKNOWN;
  const parts = Array.from({ length: count }, () => ({ files: [], seconds: 0 }));
  for (const file of [...files].sort((a, b) => time(b) - time(a) || (a < b ? -1 : 1))) {
    const least = parts.reduce((one, other) => (other.seconds < one.seconds ? other : one));
    least.files.push(file);
    least.seconds += time(file);
  }
  return parts;
}

/** Seconds of each file in a report of Vitest or Playwright. */
export function timesIn(report) {
  const times = {};
  const add = (file, milliseconds) => {
    times[file] = (times[file] ?? 0) + milliseconds / 1000;
  };
  for (const { name, startTime, endTime } of report.testResults ?? []) {
    add((isAbsolute(name) ? relative(root, name) : name).replaceAll("\\", "/"), endTime - startTime);
  }
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) for (const { duration } of test.results) add(`e2e/${spec.file}`, duration);
    }
    for (const inner of suite.suites ?? []) walk(inner);
  };
  for (const suite of report.suites ?? []) walk(suite);
  return times;
}

function main([kind, ...rest]) {
  const times = JSON.parse(readFileSync(TIMES, "utf8"));
  if (kind === "--record") {
    for (const path of rest) Object.assign(times, timesIn(JSON.parse(readFileSync(path, "utf8"))));
    const known = [...filesOf("unit"), ...filesOf("browser")].filter((file) => times[file] !== undefined);
    const kept = Object.fromEntries(known.map((file) => [file, Math.max(1, Math.round(times[file]))]));
    writeFileSync(TIMES, `${JSON.stringify(kept, null, 2)}\n`);
    return;
  }
  const [part, count] = (rest[0] ?? "").split("/").map(Number);
  if (!FOLDERS[kind] || !(part >= 1 && part <= count)) throw new Error("Say which part, such as: unit 2/4");
  console.log(split(filesOf(kind), count, times)[part - 1].files.join("\n"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
