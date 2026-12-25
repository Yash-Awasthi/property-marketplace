// Usage: node scripts/check-plan-files.mjs [--task <id or branch name>] [--base <ref>]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const list = (...args) =>
  git(...args, "-z")
    .split("\0")
    .filter(Boolean);

const { values } = parseArgs({ options: { task: { type: "string" }, base: { type: "string", default: "main" } } });
const name = values.task ?? git("rev-parse", "--abbrev-ref", "HEAD").trim();
const id = /(?:^|\/)(s\d-\d\d)(?!\d)/i.exec(name)?.[1].toUpperCase();
if (!id) {
  console.log(`No task id in "${name}", so the file lists were not checked.`);
  process.exit(0);
}

// The plan is not in the repository, so only a computer that has it can check.
if (!existsSync(join(root, "master-plan.md"))) {
  console.log("No master-plan.md here, so the file lists were not checked.");
  process.exit(0);
}
const cards = readCards(readFileSync(join(root, "master-plan.md"), "utf8"));
const own = cards.get(id);
if (!own) fail(`${id} has no card in master-plan.md.`);

const since = git("merge-base", values.base, "HEAD").trim();
const changed = new Set([
  ...list("diff", "--name-only", "--no-renames", since),
  ...list("ls-files", "--others", "--exclude-standard"),
]);
const outside = [...changed].filter((file) => file !== `docs/changes/${id}.md` && !own.has(file)).sort();
if (outside.length) {
  const lines = outside.map((file) => {
    const owners = [...cards].filter(([, files]) => files.has(file)).map(([task]) => task);
    return `  ${file} (${owners.length ? `belongs to ${owners.join(", ")}` : "on no card"})`;
  });
  fail(`Changed files that are not on the card of ${id}:\n${lines.join("\n")}`);
}
console.log(`${id}: all ${changed.size} changed files are allowed.`);

/** The "Files" list of every card: "- `folder/`: `file`, `+newfile`" or "- top folder: `file`". */
function readCards(plan) {
  const cards = new Map();
  let files;
  let inFiles = false;
  for (const line of plan.split(/\r?\n/)) {
    const heading = /^#{1,4} (?:(S\d-\d\d) )?/.exec(line);
    if (heading) {
      files = heading[1] ? new Set() : undefined;
      if (files) cards.set(heading[1], files);
      inFiles = false;
    } else if (line.startsWith("**")) inFiles = line.trim() === "**Files**";
    else if (inFiles && files && line.trim()) {
      const entry = /^- (?:`([^`]+\/)`|top folder): (.+)$/.exec(line);
      if (!entry) fail(`Cannot read this line of a file list: ${line}`);
      for (const [, file] of entry[2].matchAll(/`\+?([^`]+)`/g)) files.add(`${entry[1] ?? ""}${file}`);
    }
  }
  return cards;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
