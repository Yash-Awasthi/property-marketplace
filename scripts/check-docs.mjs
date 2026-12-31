/**
 * Keeps lists in the documents the same as the code: the tables, the requests, the pages, menus, tabs,
 * checks and switches, and the order of search results. The descriptions are written by hand and kept.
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

const ALSO = { appeal: ", also banned", restricted: ", also restricted", leaving: ", also leaving" };

/** The older requests name their rule in one table, the newer ones beside the handler. */
const RULES = new Map();
{
  const [, table] = /const TABLE[^=]*= \{([\s\S]*?)\n\};/.exec(read("apps/server/src/restriction.ts"));
  for (const [, who, routes] of table.matchAll(/^ {2}(\w+): \[([\s\S]*?)^ {2}\],/gm)) {
    for (const [, route] of routes.matchAll(/"([^"]+)"/g)) RULES.set(route.replaceAll(/:(\w+)/g, "{$1}"), who);
  }
}

/** Where the handler does not say it in a way that can be read here. */
const EXACT = {
  "GET /documents/{id}/file": "Anyone with the link",
  "GET /documents/{id}/pages/{page}": "Anyone with the link",
  "GET /staff/queues/{name}": "Staff",
  "POST /staff/queues/{name}/{id}/claim": "Staff",
  "DELETE /staff/queues/{name}/{id}/claim": "Staff",
  "GET /complaints/{number}": "Anyone with its code, or signed in, also banned",
  "POST /complaints": "Anyone. About a message: signed in",
  "POST /complaints/{number}/appeal": "Anyone with its code, or signed in, also banned",
  "POST /payments/notices": "The payment company",
};

/** The rule beside the handler, written there or in a constant of the file. */
function ruleBeside(text, code) {
  const written = /who: "(\w+)"/.exec(text)?.[1];
  if (written) return written;
  const constant = /^[^"`]*["`][^"`]+["`],\s*(?:\{ (config) \}|(\w+)),/.exec(text);
  const shared = constant && new RegExp(`const ${constant[1] ?? constant[2]} = \\{[^;]*who: "(\\w+)"`).exec(code);
  return shared?.[1];
}

/** Whom the handler lets in. */
function whoMay(name, text, code) {
  if (EXACT[name]) return EXACT[name];
  if (name.includes(" /staff/") && !/\bstaff\(/.test(text)) return "Staff";
  const role = /\bstaff\(request(?:, ("[^)]+"))?\)/.exec(text);
  // Without a role it is for administrators alone.
  if (role) return (role[1] ?? "admin").replaceAll('"', "").replaceAll(/\b[a-z]/g, (letter) => letter.toUpperCase());
  if (name.includes(" /partner/")) return "A key of an office";
  const rule = ruleBeside(text, code) ?? RULES.get(name);
  const fresh = /\brequireFresh\(/.test(text);
  if (rule === "anyone" || !(fresh || ALSO[rule] || /\b(signedIn|change)\(/.test(text))) return "Anyone";
  return `Signed in${ALSO[rule] ?? ""}${fresh ? ", with a fresh code" : ""}`;
}

function requests() {
  const found = [];
  const base = "apps/server/src/modules/";
  for (const file of files(base, ".ts")) {
    const code = read(base + file);
    const starts = [...code.matchAll(/\bapp\s*\.(get|post|put|patch|delete)(?:<[^>]*>)?\(\s*["`]([^"`]+)["`]/g)];
    for (const [at, start] of starts.entries()) {
      const indent = /[ ]*$/.exec(code.slice(0, start.index))[0];
      const [text] = code.slice(start.index, starts[at + 1]?.index).split(new RegExp(`\\n${indent}\\}?\\);`));
      // Two kinds of appointment share their routes, and so do the site and the programs of an office for uploads.
      const [hole, names] = start[2].includes("{base}")
        ? [/\$\{base\}/, ["/uploads", "/partner/uploads"]]
        : [/\$\{path\}/, ["live-video", "site-visits"]];
      const paths = hole.test(start[2]) ? names.map((name) => start[2].replace(hole, name)) : [start[2]];
      for (const path of paths) {
        const shown = path.replaceAll(/:(\w+)/g, "{$1}");
        found.push({
          group: file.split("/")[0].replace(".ts", ""),
          key: `${start[1].toUpperCase()} \`${shown}\``,
          kind: whoMay(`${start[1].toUpperCase()} ${shown}`, text, code),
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

/** Every address of the website, from the files that answer it. */
function pages() {
  const base = "apps/web/src/pages/";
  const found = [...files(base, ".astro"), ...files(base, ".ts")].map((file) => {
    const path = file
      .replace(/\.(astro|ts)$/, "")
      .replace(/\/?index$/, "")
      .replace("[lang]", "en")
      .replaceAll(/\[(?:\.\.\.)?(\w+)\]/g, "<$1>");
    return {
      group: file.startsWith("[lang]") ? "In English, and the same under /hi" : "Without a language",
      key: `\`/${path}\``,
      kind: read(base + file).includes("/sign-in?next=") ? "Signed in" : "Anyone",
    };
  });
  return found.sort((a, b) => a.group.localeCompare(b.group) || a.key.localeCompare(b.key));
}

/** The links of the header and the footer. */
function menus() {
  const [top, bottom] = read("apps/web/components/chrome.tsx")
    .split("export function Footer")
    .map((part) => [...part.matchAll(/^ {4,8}\["([^"]+)", /gm)].map(([, href]) => href));
  return [...new Set([...top, ...bottom])].map((href) => ({
    key: `\`/${href}\``,
    kind: [top.includes(href) && "Header", bottom.includes(href) && "Footer"].filter(Boolean).join(", "),
  }));
}

function accountTabs() {
  const code = read("apps/web/app/[lang]/account/tabs.ts");
  return [...code.matchAll(/^ {2}(""|\w+): \{ icon: "[\w-]+", name: \["([^"]+)"/gm)].map(([, name, label]) => ({
    key: `\`/account${name === '""' ? "" : `/${name}`}\``,
    kind: label,
  }));
}

const titled = (name) => name.replace(/^./, (letter) => letter.toUpperCase());

/** The work lists with the roles the server names for them, then the tools the console shows to each role. */
function staffPages() {
  const code = read("apps/web/app/[lang]/staff/console.tsx");
  const roles = new Map(
    [
      ...read("apps/server/src/modules/staff/queues.ts").matchAll(/^ {2}"?([\w-]+)"?: \{\n {4}roles: \[([^\]]+)\]/gm),
    ].map(([, name, list]) => [name, list.replaceAll('"', "").split(", ").map(titled).join(", ")]),
  );
  const lists = code.slice(code.indexOf("const names:"), code.indexOf("const waiting"));
  const tools = code.slice(code.indexOf("const tools:"), code.indexOf("const open:"));
  const people = tools.indexOf("people: [");
  const admin = tools.indexOf("admin && {");
  return [
    ...[...lists.matchAll(/^ {4}"?([\w-]+)"?: t\("([^"]+)"/gm)].map(([, name, label]) => ({
      group: "Work lists",
      key: `\`/staff/${name}\` ${label}`,
      kind: roles.get(name) ?? "Unknown",
    })),
    ...[...tools.matchAll(/^ {4,6}"?([\w-]+)"?: \[\s*t\("([^"]+)"/gm)].map((found) => ({
      group: "Tools",
      key: `\`/staff/${found[1]}\` ${found[2]}`,
      kind: found.index > admin ? "Admin" : found.index >= people - 6 ? "Reviewer, Support" : "Reviewer",
    })),
  ];
}

/** One check never hides an offer that is public already. */
function checks() {
  const code = read("apps/server/src/publishing.ts");
  const [, list] = /CHECKS = \[([\s\S]*?)\]/.exec(code);
  const [, soft] = /blocking = CHECKS\.filter\(.*kind !== "(\w+)"\)/.exec(code);
  return [...list.matchAll(/"(\w+)"/g)].map(([, name]) => ({
    key: `\`${name}\``,
    kind: name === soft ? "Not published. When public: stays, new contact stops" : "Not published. When public: hidden",
  }));
}
function switchList() {
  const [, list] = /export const switches = \{([\s\S]*?)\n\};/.exec(read("apps/server/src/settings.ts"));
  return [...list.matchAll(/^ {2}(\w+): (.+),$/gm)].map(([, name, value]) => ({
    key: `\`${name}\``,
    kind: { true: "On", false: "Off" }[value] ?? (value.includes('"test"') ? "On" : "Off in production"),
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

put("docs/engineering/data-model.md", "tables", ["Table", "Kind", "What it holds"], tables());
put("docs/engineering/api.md", "requests", ["Request", "Who", "Purpose"], requests());
const SCREENS = "docs/product/screens.md";
put(SCREENS, "menus", ["Address", "Where", "Name and target"], menus());
put(SCREENS, "pages", ["Address", "Who", "What it holds"], pages());
put(SCREENS, "account", ["Address", "Tab", "What one can do there"], accountTabs());
put(SCREENS, "staff", ["Page", "Who, besides an administrator", "What is done there"], staffPages());
put("docs/product/overview.md", "checks", ["Check", "Until it passes", "What it asks, and who decides"], checks());
put("docs/operations/configuration.md", "switches", ["Switch", "Start", "What it does"], switchList());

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
