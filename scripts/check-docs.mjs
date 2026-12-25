/**
 * Keeps three lists in the documents the same as the code: the tables, the requests and the order
 * of search results. The descriptions are written by hand in the documents and kept.
 *
 *   node scripts/check-docs.mjs           fails when a list differs or a description is missing
 *   node scripts/check-docs.mjs --write   writes the lists again
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8").replaceAll("\r\n", "\n");
const files = (path, end) =>
  readdirSync(fileURLToPath(new URL(path, root)), { recursive: true })
    .map((name) => String(name).replaceAll("\\", "/"))
    .filter((name) => name.endsWith(end))
    .sort();

/** Every table with what the newest migration calls it: public, private or staff. */
function tables() {
  const kinds = new Map();
  for (const file of files("database/", ".sql").filter((name) => /^\d{3}_/.test(name))) {
    const sql = read(`database/${file}`).replace(/--[^\n]*/g, "");
    for (const [, name] of sql.matchAll(/^create table (\w+)\b(?!\.)/gm)) kinds.set(name, "");
    for (const [, name] of sql.matchAll(/^drop table (?:if exists )?(\w+)/gm)) kinds.delete(name);
    if (file.startsWith("020_")) {
      // The rules are made in loops over these names.
      const [, own, staff, program] = /as x\(name|unnest/.test(sql) ? sql.split(/for t in/) : [];
      for (const [, name] of own.matchAll(/^\s+\('(\w+)',/gm)) kinds.set(name, "private");
      for (const part of [staff, program]) {
        const names = /array\[([^\]]+)\]/.exec(part)[1];
        for (const [, name] of names.matchAll(/'(\w+)'/g)) kinds.set(name, "staff");
      }
      const open = /foreach t in array array\[([^\]]+)\]/.exec(sql)[1];
      for (const [, name] of open.matchAll(/'(\w+)'/g)) if (kinds.has(name)) kinds.set(name, "public");
    }
    for (const [, name, kind] of sql.matchAll(/^comment on table (\w+) is '(public|private|staff)'/gm)) {
      kinds.set(name, kind);
    }
  }
  return [...kinds].sort(([a], [b]) => a.localeCompare(b)).map(([name, kind]) => ({ key: `\`${name}\``, kind }));
}

const WHO = {
  appeal: "Signed in, also banned",
  restricted: "Signed in, also restricted",
  leaving: "Signed in, also leaving",
};

/** Where the handler does not say it in a way that can be read here. */
const EXACT = {
  "GET /documents/{id}/file": "Anyone with the link",
  "GET /documents/{id}/pages/{page}": "Anyone with the link",
  "GET /staff/queues/{name}": "Staff",
  "POST /complaints": "Anyone. About a message: signed in",
  "POST /payments/notices": "The payment company",
};

/** Whom the handler lets in, read from its first lines. */
function whoMay(name, text) {
  if (EXACT[name]) return EXACT[name];
  if (name.includes(" /staff/") && !/\bstaff\(/.test(text)) return "Staff";
  const role = /\bstaff\(request(?:, ("[^)]+"))?\)/.exec(text);
  if (role)
    return role[1] ? role[1].replaceAll('"', "").replaceAll(/\b[a-z]/g, (letter) => letter.toUpperCase()) : "Staff";
  const rule = /who: "(\w+)"/.exec(text)?.[1];
  if (/\brequireFresh\(/.test(text)) return "Signed in, with a fresh code";
  if (rule && WHO[rule]) return WHO[rule];
  if (/\b(signedIn|change)\(/.test(text) && rule !== "anyone") return "Signed in";
  return "Anyone";
}

function requests() {
  const found = [];
  const base = "apps/server/src/modules/";
  for (const file of files(base, ".ts")) {
    const code = read(base + file);
    const starts = [...code.matchAll(/\bapp\s*\.(get|post|put|patch|delete)(?:<[^>]*>)?\(\s*["`]([^"`]+)["`]/g)];
    for (const [at, start] of starts.entries()) {
      const text = code.slice(start.index, starts[at + 1]?.index);
      // Two kinds of appointment share their routes, and so do the site and the programs of an office for uploads.
      const [hole, names] = start[2].includes("${base}")
        ? ["${base}", ["/uploads", "/partner/uploads"]]
        : ["${path}", ["live-video", "site-visits"]];
      const paths = start[2].includes(hole)
        ? names.map((name) => start[2].replace(hole, name))
        : [start[2]];
      for (const path of paths) {
        const shown = path.replaceAll(/:(\w+)/g, "{$1}");
        found.push({
          group: file.split("/")[0].replace(".ts", ""),
          key: `${start[1].toUpperCase()} \`${shown}\``,
          kind: whoMay(`${start[1].toUpperCase()} ${shown}`, text),
        });
      }
    }
  }
  return found.sort(
    (a, b) =>
      a.group.localeCompare(b.group) ||
      a.key.split(" ")[1].localeCompare(b.key.split(" ")[1]) ||
      a.key.localeCompare(b.key),
  );
}

function factors() {
  const code = read("apps/server/src/modules/search/order.ts");
  const list = /FACTORS = \[([\s\S]*?)\]/.exec(code)[1];
  return [...list.matchAll(/weight: (\d+), policy: "([^"]+)"/g)].map(([, weight, policy]) => ({
    key: policy,
    kind: weight,
  }));
}

const problems = [];
const START = (name) => `<!-- list: ${name}. Written by scripts/check-docs.mjs, only the last column by hand -->`;
const END = "<!-- end of list -->";

/** Rows of the old list by their first cell, so that what people wrote is kept. */
function described(old) {
  const words = new Map();
  for (const line of old.split("\n")) {
    const cells = line.split(/(?<!\\)\|/).map((cell) => cell.trim());
    if (cells.length >= 5) words.set(cells[1], cells.at(-2));
  }
  return words;
}

function put(path, name, head, rows) {
  const text = read(path);
  const from = text.indexOf(START(name));
  const to = text.indexOf(END, from);
  if (from < 0 || to < 0) return problems.push(`${path} has no place for the list "${name}"`);
  const old = text.slice(from, to);
  const words = described(old);
  let out = `${START(name)}\n`;
  let group;
  for (const row of rows) {
    if (row.group !== group || group === undefined) {
      if (row.group !== group) out += `\n### ${row.group[0].toUpperCase()}${row.group.slice(1).replaceAll("-", " ")}\n`;
      if (row.group !== group || !out.includes("| --- |"))
        out += `\n| ${head.join(" | ")} |\n| ${head.map(() => "---").join(" | ")} |\n`;
      group = row.group;
    }
    const about = words.get(row.key);
    if (!about) problems.push(`${path}: say what ${row.key} is for`);
    out += `| ${row.key} | ${row.kind} | ${about ?? ""} |\n`;
  }
  out += "\n";
  const same = old === out;
  if (process.argv.includes("--write")) writeFileSync(new URL(path, root), text.slice(0, from) + out + text.slice(to));
  else if (!same)
    problems.push(`${path}: the list "${name}" differs from the code. Run node scripts/check-docs.mjs --write`);
}

put("docs/06-data-model.md", "tables", ["Table", "Kind", "What it holds"], tables());
put("docs/07-api.md", "requests", ["Request", "Who", "Purpose"], requests());

const policy = read("docs/legal/listing-ranking-policy.md");
let last = -1;
for (const { key } of factors()) {
  const at = policy.indexOf(key);
  if (at < 0) problems.push(`listing-ranking-policy.md does not name the factor "${key}"`);
  else if (at < last) problems.push(`listing-ranking-policy.md names "${key}" out of the order of weight`);
  last = Math.max(last, at);
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("The lists in the documents match the code.");
