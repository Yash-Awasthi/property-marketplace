import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { migrate } from "../src/migrate.ts";
import { PORT } from "./setup.ts";

const MIGRATIONS = new URL("../../../database/", import.meta.url);
const TESTS = new URL("tests/", MIGRATIONS);
const url = (database: string) => `postgres://owner:dev-only@localhost:${PORT}/${database}`;
let client: pg.Client;

const numbers = async (folder: URL, name: RegExp) => (await readdir(folder)).filter((file) => name.test(file)).sort();
const files = await numbers(TESTS, /^\d{3}_.+_test\.sql$/);

/** One statement at a time, as psql does, so each is its own transaction. */
const statements = (text: string) =>
  (text.replaceAll(/^\\.*$|--.*$/gm, "").match(/(?:\$\$[\s\S]*?\$\$|'[^']*'|[^;])+;/g) ?? []).filter((part) =>
    part.trim(),
  );

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: url("postgres") });
  await admin.connect();
  await admin.query("create database rules");
  await admin.end();
  await migrate(url("rules"));
  client = new pg.Client({ connectionString: url("rules") });
  await client.connect();
});
afterAll(() => client.end());

test("migrations run once and are not repeated", async () => {
  expect(await migrate(url("rules"))).toEqual([]);
});

// In the order of their names: each file uses the rows of the ones before it.
test.each(files)("%s: every rule is enforced", async (name) => {
  const notices: string[] = [];
  const listen = (notice: { message?: string }) => notices.push(notice.message ?? "");
  client.on("notice", listen);
  const text = await readFile(fileURLToPath(new URL(name, TESTS)), "utf8");
  for (const statement of statements(text)) await client.query(statement);
  client.off("notice", listen);
  const rules = text.match(/^\s*(select|perform) expect(_error|_refused)?\(/gm) ?? [];
  expect(rules.length).toBeGreaterThan(0);
  expect(notices.filter((line) => line.startsWith("ok:"))).toHaveLength(rules.length);
});

test("every migration has its rule file", async () => {
  const migrations = await numbers(MIGRATIONS, /^\d{3}_.+\.sql$/);
  expect(files.map((file) => file.replace("_test.sql", ".sql"))).toEqual(migrations);
});
