import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { keyedHash } from "../src/crypto.ts";
import { PORT } from "./setup.ts";

const NAME = "manage_test";
const url = (database: string) => `postgres://owner:dev-only@localhost:${PORT}/${database}`;
const run = async (...args: string[]) =>
  (
    await promisify(execFile)(process.execPath, ["src/manage.ts", ...args], {
      cwd: resolve(import.meta.dirname, ".."),
      env: { ...process.env, OWNER_DATABASE_URL: url(NAME) },
    })
  ).stdout;

let main: pg.Client;
beforeAll(async () => {
  main = new pg.Client({ connectionString: url("marketplace") });
  await main.connect();
  await main.query(`create database ${NAME}`);
});
afterAll(async () => {
  await main.query(`drop database ${NAME} with (force)`);
  await main.end();
});

test("an empty database is prepared closed, and gets exactly one first administrator", async () => {
  expect(await run("migrate")).toContain("001_core.sql");
  expect(await run("migrate")).toContain("none");

  const client = new pg.Client({ connectionString: url(NAME) });
  await client.connect();
  try {
    const { rows: rules } = await client.query("select open_to_public, reviewed_by from state_rule_set");
    expect(rules).toEqual([{ open_to_public: false, reviewed_by: null }]);
    expect((await client.query("select 1 from account")).rowCount).toBe(0);

    expect(await run("admin", "9876543210")).toContain("Nothing changed");
    for (const phone of ["+919876543210", "+919876543211"]) {
      await client.query(
        "insert into account (phone_hash, phone_encrypted, display_name, language, adult_confirmed_at) values ($1, $1, 'Person', 'en', now())",
        [keyedHash(phone)],
      );
    }
    expect(await run("admin", "98765 43210")).toContain("first admin");
    expect(await run("admin", "9876543211")).toContain("Nothing changed");
    expect((await client.query("select 1 from account_role where role = 'admin'")).rowCount).toBe(1);
    expect((await client.query("select 1 from audit_event where action = 'role.first_admin'")).rowCount).toBe(1);
  } finally {
    await client.end();
  }
});

test("new keys have the right form and are never the same", async () => {
  const [first, second] = await Promise.all([run("keys"), run("keys")]);
  expect(first).toMatch(
    /^HASH_KEY=[0-9a-f]{64}\nDATA_KEY=[0-9a-f]{64}\nPUSH_PUBLIC_KEY=\S{80,}\nPUSH_PRIVATE_KEY=\S{40,}\n$/,
  );
  expect(first).not.toBe(second);
});
