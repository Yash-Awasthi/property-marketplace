import { describe, expect, test } from "vitest";
import { compare, read } from "./check-tests.mjs";

const PATH = "apps/server/test/a.test.ts";
const file = (before, after, path = PATH) => ({ path, before, after });
const problemsOf = (...files) => compare(files).problems;

const TWO = `
test("adds", () => {
  expect(add(1, 2)).toBe(3);
  expect(add(0, 0)).toBe(0);
});
test("refuses text", () => {
  expect(() => add("1", 2)).toThrow("number");
});`;

describe("a change that asks for less is refused", () => {
  test("a test that is gone", () => {
    const after = TWO.slice(0, TWO.indexOf('test("refuses'));
    expect(problemsOf(file(TWO, after))).toEqual([`${PATH}: the test "refuses text" is gone`]);
  });

  test("a whole file that is gone names every test in it", () => {
    expect(problemsOf(file(TWO, null))).toEqual([
      `${PATH}: the test "adds" is gone with its file`,
      `${PATH}: the test "refuses text" is gone with its file`,
    ]);
  });

  test("a check taken out of a test", () => {
    const after = TWO.replace("  expect(add(0, 0)).toBe(0);\n", "");
    expect(problemsOf(file(TWO, after))).toEqual([`${PATH}: "adds" checks 1 things, before 2`]);
  });

  test("a check that is only a comment now", () => {
    const after = TWO.replace("expect(add(0, 0))", "// expect(add(0, 0))");
    expect(problemsOf(file(TWO, after))).toEqual([`${PATH}: "adds" checks 1 things, before 2`]);
  });

  test("a check taken out of a helper", () => {
    const helper = "const ok = (reply) => { expect(reply.status).toBe(200); expect(reply.body).toEqual({}); };";
    const after = "const ok = (reply) => { expect(reply.status).toBe(200); };";
    expect(problemsOf(file(helper, after))).toEqual([`${PATH}: the helpers check 1 things, before 2`]);
  });

  test.each([
    ["toBeTruthy()", '"adds" has a loose check where an exact one was'],
    ["toBeDefined()", '"adds" has a loose check where an exact one was'],
    ["toEqual(expect.any(Number))", '"adds" has a loose check where an exact one was'],
  ])("an exact check that became %s", (loose, said) => {
    expect(problemsOf(file(TWO, TWO.replace("toBe(3)", loose)))).toEqual([`${PATH}: ${said}`]);
  });

  test.each([
    ['test.skip("adds"', "test.skip"],
    ['test.only("adds"', "test.only"],
    ['test.fails("adds"', "test.fails"],
    ['test.skipIf(process.env.CI)("adds"', "test.skipIf"],
    ['test.concurrent.skip("adds"', "test.concurrent.skip"],
  ])("a test switched off with %s", (start, how) => {
    expect(problemsOf(file(TWO, TWO.replace('test("adds"', start)))).toEqual([
      `${PATH}: ${how} switches off more than before (line 2)`,
    ]);
  });

  test("a skip inside a browser test", () => {
    const after = TWO.replace("  expect(add(1, 2))", '  test.skip(true, "Later");\n  expect(add(1, 2))');
    expect(problemsOf(file(TWO, after))).toEqual([`${PATH}: test.skip switches off more than before (line 3)`]);
  });

  test("a test that left its group while another one with its name stays", () => {
    const groups = (...names) =>
      names.map((name) => `describe("${name}", () => { test("works", () => {}); });`).join("\n");
    expect(problemsOf(file(groups("a", "b"), groups("a")))).toEqual([`${PATH}: the test "b > works" is gone`]);
  });

  test.each([
    ["in the call", 'test.each([[1, 2], [3, 4]])("adds", (a, b) => {});', ", [3, 4]", '"adds" tries 1 cases, before 2'],
    [
      "in a constant",
      'const ROWS = [1, 2, 3] as const;\ntest.each(ROWS)("adds", (a) => {});',
      ", 3",
      '"adds" tries 2 cases, before 3',
    ],
    [
      "in a loop",
      'test("adds", () => { for (const a of [1, 2]) expect(a).toBe(a); });',
      ", 2",
      '"adds" tries 1 cases, before 2',
    ],
    [
      "of a group",
      'describe.each([1, 2])("%s", () => { test("adds", () => {}); });',
      ", 2",
      "groups and helpers try 1 cases, before 2",
    ],
  ])("a row of a table %s", (_where, before, row, said) => {
    expect(problemsOf(file(before, before.replace(row, "")))).toEqual([`${PATH}: ${said}`]);
  });

  test("a skipped group", () => {
    const group = `describe("sums", () => {${TWO}});`;
    expect(problemsOf(file(group, group.replace("describe(", "describe.skip(")))).toEqual([
      `${PATH}: describe.skip switches off more than before (line 1)`,
    ]);
  });
});

describe("an honest change passes", () => {
  test("a new test, a new check and a new file", () => {
    const after = TWO.replace(
      "expect(add(0, 0)).toBe(0);",
      "expect(add(0, 0)).toBe(0);\n  expect(add(-1, 1)).toBe(0);",
    );
    expect(problemsOf(file(TWO, `${after}\ntest("more", () => { expect(1).toBe(1); });`))).toEqual([]);
    expect(problemsOf(file(null, TWO))).toEqual([]);
  });

  test("a test that moves to another file with its checks", () => {
    const [first, second] = [TWO.slice(0, TWO.indexOf('test("refuses')), TWO.slice(TWO.indexOf('test("refuses'))];
    expect(problemsOf(file(TWO, first), file(null, second, "apps/server/test/b.test.ts"))).toEqual([]);
  });

  test("a test that moves into a group, or out of one", () => {
    const group = `describe("sums", () => {${TWO}});`;
    expect(problemsOf(file(TWO, group))).toEqual([]);
    expect(problemsOf(file(group, TWO))).toEqual([]);
    expect(problemsOf(file(TWO, group.replace("toBe(3)", "toBeTruthy()")))).toEqual([
      `${PATH}: "adds" has a loose check where an exact one was`,
    ]);
  });

  test("a table that moves into a constant, with a row more", () => {
    const after = 'const ROWS = [1, 2, 3];\ntest.each(ROWS)("adds", (a) => {});';
    expect(problemsOf(file('test.each([1, 2])("adds", (a) => {});', after))).toEqual([]);
  });

  test("a helper that moves to another file", () => {
    const helper = "export const ok = (reply) => { expect(reply.status).toBe(200); };";
    expect(problemsOf(file(helper + TWO, TWO), file("", helper, "apps/server/test/help.ts"))).toEqual([]);
  });

  test("a skip that was there before, and one that is taken away", () => {
    const skipped = TWO.replace('test("adds"', 'test.skip("adds"');
    expect(problemsOf(file(skipped, `${skipped}\n`))).toEqual([]);
    expect(problemsOf(file(skipped, TWO))).toEqual([]);
  });
});

test("a changed expected value is shown to the reader, and does not stop the change", () => {
  const { problems, notes } = compare([file(TWO, TWO.replace("toBe(3)", "toBe(4)"))]);
  expect(problems).toEqual([]);
  expect(notes).toEqual([`${PATH}: "adds" expects something else than 3`]);
});

test("the rows of test.each, groups, template titles and polled checks are read", () => {
  const { tests } = read(`
    describe("group", () => {
      test.each([[1], [2]])("row %s", (n) => { expect(n).toBeGreaterThan(0); });
      for (const name of NAMES) test(\`opens \${name}\`, async () => {
        await expect.poll(() => open(name)).toBe(true);
        expect.soft(name).not.toBe("");
      });
    });`);
  expect([...tests].map(([title, { checks }]) => [title, checks])).toEqual([
    ["group > row %s", 1],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the title as it is written in the file
    ["group > opens ${name}", 2],
  ]);
});
