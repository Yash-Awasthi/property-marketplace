import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { migrate } from "../src/migrate.ts";
import { PORT } from "./setup.ts";

const TESTS = new URL("../../../database/tests/", import.meta.url);
const url = (database: string) => `postgres://owner:dev-only@localhost:${PORT}/${database}`;
let client: pg.Client;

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

for (const [name, rules] of [
  ["001_core_test.sql", 22],
  ["002_full_product_test.sql", 16],
  ["003_access_test.sql", 19],
] as const) {
  test(`${name}: every rule is enforced`, async () => {
    const notices: string[] = [];
    const listen = (notice: { message?: string }) => notices.push(notice.message ?? "");
    client.on("notice", listen);
    const text = await readFile(fileURLToPath(new URL(name, TESTS)), "utf8");
    for (const statement of statements(text)) await client.query(statement);
    client.off("notice", listen);
    expect(notices.filter((line) => line.startsWith("ok:"))).toHaveLength(rules);
  });
}

test("every rule file is covered above", async () => {
  expect((await readdir(TESTS)).length).toBe(3);
});
