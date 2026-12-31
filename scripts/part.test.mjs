import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { filesOf, split, timesIn } from "./part.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

describe.each([
  ["unit", 6, /\.test\.(ts|tsx|mjs)$/, ""],
  ["browser", 8, /\.spec\.ts$/, "apps/web/"],
])("the %s tests", (kind, count, pattern, folder) => {
  test("the parts hold each file that git knows, and each once", () => {
    const known = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      encoding: "utf8",
    });
    const wanted = [...new Set(known.split("\n"))].filter((path) => pattern.test(path) && path.startsWith(folder));
    expect(wanted.length).toBeGreaterThan(20);
    const parts = Array.from({ length: count }, (_, index) =>
      execFileSync("node", ["scripts/part.mjs", kind, `${index + 1}/${count}`], { cwd: root, encoding: "utf8" })
        .trim()
        .split("\n"),
    );
    expect(
      parts
        .flat()
        .map((path) => folder + path)
        .sort(),
    ).toEqual(wanted.sort());
  });

  test("a part that does not exist is an error, not an empty run", () => {
    const ask = (which) => () => execFileSync("node", ["scripts/part.mjs", kind, which], { cwd: root, stdio: "pipe" });
    for (const which of ["0/4", "5/4", "4", ""]) expect(ask(which), which).toThrow("Say which part");
  });
});

test("each part gets about the same time", () => {
  const times = { a: 60, b: 50, c: 30, d: 20, e: 10 };
  const parts = split(["e", "d", "c", "b", "a"], 2, times);
  // 60 + 20 + 10 and 50 + 30
  expect(parts).toEqual([
    { files: ["a", "d", "e"], seconds: 90 },
    { files: ["b", "c"], seconds: 80 },
  ]);
  // A file without a time still runs.
  expect(split(["new", "a"], 2, times).map(({ files }) => files)).toEqual([["a"], ["new"]]);
});

test("the times come from the reports of both runners", () => {
  expect(
    timesIn({ testResults: [{ name: `${root}apps/server/test/geo.test.ts`, startTime: 1000, endTime: 3500 }] }),
  ).toEqual({ "apps/server/test/geo.test.ts": 2.5 });
  const spec = (...durations) => ({
    file: "map.spec.ts",
    tests: durations.map((duration) => ({ results: [{ duration }] })),
  });
  expect(timesIn({ suites: [{ specs: [spec(1000)], suites: [{ specs: [spec(500, 2000)] }] }] })).toEqual({
    "e2e/map.spec.ts": 3.5,
  });
  expect(filesOf("browser")).toContain("e2e/map.spec.ts");
});
