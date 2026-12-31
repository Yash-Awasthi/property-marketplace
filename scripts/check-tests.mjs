/**
 * Refuses a change that makes the tests ask for less: a test that is gone, switched off or checks fewer things,
 * and a changed file of the database. A red test is a reason to correct the code, not the test.
 *
 *   node scripts/check-tests.mjs                 compares with where this branch left origin/main
 *   node scripts/check-tests.mjs --base <commit>
 *   node scripts/check-tests.mjs --agreed        a person has agreed to it, so it only reports
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseAst } from "vitest/node";

/** Tests and the helpers beside them. */
const TEST_FILE = /(\.(test|spec|setup)\.(ts|tsx|mts|mjs)|^apps\/\w+\/(test|e2e)\/.+\.ts)$/;
const STARTS = new Set(["test", "it", "describe"]);
const OFF = new Set(["skip", "only", "todo", "fixme", "fails", "fail", "skipIf", "runIf"]);
/** They pass for almost any value, so changing an exact check into one of these weakens the test. */
const LOOSE = new Set(["toBeTruthy", "toBeFalsy", "toBeDefined", "anything", "any"]);

/** The names of a chain of calls: test.each(rows)("title") gives ["test", "each"]. */
function chain(node) {
  if (node.type === "Identifier") return [node.name];
  if (node.type === "MemberExpression") return [...chain(node.object), node.property.name ?? node.property.value];
  if (node.type === "CallExpression") return chain(node.callee);
  if (node.type === "TaggedTemplateExpression") return chain(node.tag);
  return [""];
}

function nothing() {
  return { checks: 0, loose: 0, cases: 0, wanted: [] };
}

/** What one test file asks for: its tests with their checks, and what is switched off. */
export function read(code, path = "a.test.ts") {
  const tests = new Map();
  /** Checks in helpers beside the tests. */
  const beside = nothing();
  const off = [];
  const at = (node) => code.slice(0, node.start).split("\n").length;
  const body = parseAst(code, { lang: path.endsWith("tsx") ? "tsx" : "ts" }).body;
  /** Rows of a table of cases, written on the spot or as a constant of the file. */
  const tables = new Map();
  const bare = (node) => (/^TS(As|Satisfies)/.test(node?.type) ? bare(node.expression) : node);
  for (const { declarations } of body.map((part) => part.declaration ?? part)) {
    for (const { id, init } of declarations ?? []) if (id.name) tables.set(id.name, bare(init));
  }
  const rows = (node) => {
    const list = node?.type === "Identifier" ? tables.get(node.name) : bare(node);
    return list?.type === "ArrayExpression" ? list.elements.length : 0;
  };

  const walk = (node, into, titles) => {
    if (!node || typeof node !== "object") return;
    if (node.type === "ForOfStatement") into.cases += rows(node.right);
    if (Array.isArray(node)) {
      for (const part of node) walk(part, into, titles);
      return;
    }
    if (node.type === "CallExpression") {
      const names = chain(node.callee);
      if (names.at(-1) === "each" && node.callee.type === "MemberExpression") into.cases += rows(node.arguments[0]);
      if (STARTS.has(names[0])) {
        const [first] = node.arguments;
        const titled = first && (first.type === "Literal" || first.type === "TemplateLiteral");
        const switched = names.find((name) => OFF.has(name));
        // test.each(rows) is called twice, and only the outer call has the title.
        if (switched && node.callee.type === "MemberExpression") off.push({ how: names.join("."), line: at(node) });
        const holds = node.arguments.some((part) => /Function/.test(part.type));
        if (titled && holds) {
          const title = [...titles, code.slice(first.start + 1, first.end - 1)];
          if (names[0] === "describe" || names.includes("describe")) {
            for (const part of [node.callee, ...node.arguments]) walk(part, into, title);
            return;
          }
          const key = title.join(" > ");
          const found = tests.get(key) ?? nothing();
          tests.set(key, found);
          walk(node.callee, found, title);
          for (const part of node.arguments) walk(part, found, title);
          return;
        }
      }
      if (node.callee.type === "MemberExpression" && names[0] === "expect" && LOOSE.has(names.at(-1))) into.loose++;
      const direct = node.callee.type === "Identifier" && node.callee.name === "expect";
      const kind = node.callee.type === "MemberExpression" && node.callee.object.name === "expect" && names[1];
      if (direct || kind === "soft" || kind === "poll") into.checks++;
      else if (names[0] === "expect" && node.arguments.length) {
        into.wanted.push(node.arguments.map((part) => code.slice(part.start, part.end)).join(", "));
      }
    }
    for (const [name, value] of Object.entries(node)) if (name !== "parent") walk(value, into, titles);
  };
  walk(body, beside, []);
  return { tests, beside, off };
}

const NOTHING = { tests: new Map(), beside: nothing(), off: [] };

/** `files`: [{ path, before, after }] with the text of each side, or null where the file is not there. */
export function compare(files) {
  const problems = [];
  const notes = [];
  const seen = files.map(({ path, before, after }) => ({
    path,
    after,
    was: before === null ? NOTHING : read(before, path),
    is: after === null ? NOTHING : read(after, path),
  }));
  // A test may move to another file, with everything it checks.
  const moved = new Map(seen.flatMap(({ is }) => [...is.tests]));
  // Or into another group, or out of one. Only a test that is new can be such a one, and only for one old test.
  const known = new Set(seen.flatMap(({ was }) => [...was.tests.keys()]));
  const own = (title) => title.split(" > ").at(-1);
  const regrouped = [...moved].filter(([title]) => !known.has(title));
  const fromGroup = (title) => {
    const at = regrouped.findIndex(([other]) => own(other) === own(title));
    return at < 0 ? undefined : regrouped.splice(at, 1)[0][1];
  };
  const less = (what) => {
    const sum = (side) => seen.reduce((total, file) => total + file[side].beside[what], 0);
    return sum("is") < sum("was");
  };
  const helpersCheckLess = less("checks");
  const helpersTryLess = less("cases");

  for (const { path, was, is, after } of seen) {
    for (const [title, old] of was.tests) {
      const now = is.tests.get(title) ?? moved.get(title) ?? fromGroup(title);
      if (!now) {
        problems.push(`${path}: the test "${title}" is gone${after === null ? " with its file" : ""}`);
        continue;
      }
      if (now.checks < old.checks) {
        problems.push(`${path}: "${title}" checks ${now.checks} things, before ${old.checks}`);
      } else if (now.loose > old.loose && now.checks - now.loose < old.checks - old.loose) {
        problems.push(`${path}: "${title}" has a loose check where an exact one was`);
      }
      if (now.cases < old.cases) {
        problems.push(`${path}: "${title}" tries ${now.cases} cases, before ${old.cases}`);
      }
      const kept = [...now.wanted];
      const changed = old.wanted.filter((value) => {
        const place = kept.indexOf(value);
        if (place >= 0) kept.splice(place, 1);
        return place < 0;
      });
      if (changed.length) notes.push(`${path}: "${title}" expects something else than ${changed.join(" and ")}`);
    }
    if (helpersCheckLess && is.beside.checks < was.beside.checks) {
      problems.push(`${path}: the helpers check ${is.beside.checks} things, before ${was.beside.checks}`);
    }
    if (helpersTryLess && is.beside.cases < was.beside.cases) {
      problems.push(`${path}: groups and helpers try ${is.beside.cases} cases, before ${was.beside.cases}`);
    }
    const count = (list, how) => list.filter((one) => one.how === how).length;
    for (const how of new Set(is.off.map((one) => one.how))) {
      if (count(is.off, how) <= count(was.off, how)) continue;
      const lines = is.off.filter((one) => one.how === how).map((one) => one.line);
      problems.push(`${path}: ${how} switches off more than before (line ${lines.join(", ")})`);
    }
  }
  return { problems, notes };
}

function main() {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const lines = (text) => text.split("\n").filter(Boolean);
  const given = process.argv.indexOf("--base");
  const base = git("merge-base", given > 0 ? process.argv[given + 1] : "origin/main", "HEAD").trim();
  const agreed = process.argv.includes("--agreed");

  const changed = lines(git("diff", "--name-status", "--no-renames", base)).map((line) => line.split("\t"));
  const added = lines(git("ls-files", "--others", "--exclude-standard")).map((path) => ["A", path]);
  const files = [...changed, ...added]
    .filter(([, path]) => TEST_FILE.test(path))
    .map(([state, path]) => ({
      path,
      before: state === "A" ? null : git("show", `${base}:${path}`),
      after: state !== "D" && existsSync(`${root}${path}`) ? readFileSync(`${root}${path}`, "utf8") : null,
    }));
  const { problems, notes } = compare(files);
  for (const [state, path] of changed) {
    if (path.startsWith("database/") && state !== "A") {
      problems.push(`${path}: a file of the database never changes. Add one with the next number`);
    }
  }

  const list = (title, items) => (items.length ? `${title}\n\n${items.map((item) => `- ${item}`).join("\n")}\n\n` : "");
  const report = [
    list(agreed ? "The tests ask for less, and a person agreed to it:" : "The tests ask for less:", problems),
    list("Expected values changed. Compare them with what the product should do:", notes),
  ].join("");
  if (process.env.GITHUB_STEP_SUMMARY && report) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Changed tests\n\n${report}`);
  }
  if (report) console.log(report.trim());
  if (problems.length && !agreed) {
    console.error("\nCorrect the code, or bring the tests back. Only a person can agree to fewer tests.");
    process.exit(1);
  }
  console.log(`Compared ${files.length} changed test files with ${base.slice(0, 9)}.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
