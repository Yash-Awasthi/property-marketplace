import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { keyedHash } from "../src/crypto.ts";
import { env } from "../src/env.ts";
import { DATABASE, PORT } from "./setup.ts";

const NAME = "manage_test";
const url = (database: string) => `postgres://owner:dev-only@localhost:${PORT}/${database}`;
const runWith = async (env: object, ...args: string[]) =>
  (
    await promisify(execFile)(process.execPath, ["src/manage.ts", ...args], {
      cwd: resolve(import.meta.dirname, ".."),
      env: { ...process.env, OWNER_DATABASE_URL: url(NAME), ...env },
    })
  ).stdout;
const run = (...args: string[]) => runWith({}, ...args);

let main: pg.Client;
beforeAll(async () => {
  main = new pg.Client({ connectionString: url(DATABASE) });
  await main.connect();
  await main.query(`create database ${NAME}`);
});
afterAll(async () => {
  await main.query(`drop database ${NAME} with (force)`);
  await main.end();
});

// Every command is a program of its own, and there are many.
test("an empty database is prepared closed, and the server appoints two administrators", {
  timeout: 120_000,
}, async () => {
  expect(await run("migrate")).toContain("001_core.sql");
  expect(await run("migrate")).toContain("none");
  expect(await run("prepare")).toContain("are in");
  await expect(run("prepare")).rejects.toThrow("There are places already");

  const client = new pg.Client({ connectionString: url(NAME) });
  await client.connect();
  try {
    const { rows: rules } = await client.query("select open_to_public, reviewed_by from state_rule_set");
    expect(rules).toEqual([{ open_to_public: false, reviewed_by: null }]);
    expect((await client.query("select 1 from account")).rowCount).toBe(0);

    expect(await run("admin", "9876543210")).toContain("Nothing changed");
    for (const phone of ["+919876543210", "+919876543211", "+919876543212"]) {
      await client.query(
        "insert into account (phone_hash, phone_encrypted, display_name, language, adult_confirmed_at) values ($1, $1, 'Person', 'en', now())",
        [keyedHash(phone)],
      );
    }
    expect(await run("admin", "98765 43210")).toContain("now an administrator");
    expect(await run("admin", "9876543210")).toContain("Nothing changed");
    // The key was changed, and `rotate` has not written the contacts again yet.
    const changed = { HASH_KEY: "b".repeat(64), HASH_KEYS_OLD: env.HASH_KEY };
    expect(await runWith(changed, "admin", "9876543211")).toContain("now an administrator");
    expect(await run("admin", "9876543212")).toContain("Nothing changed");
    expect((await client.query("select 1 from account_role where role = 'admin'")).rowCount).toBe(2);
    expect((await client.query("select 1 from audit_event where action = 'role.server_admin'")).rowCount).toBe(2);

    await client.query(
      "insert into passkey (credential_id, account_id, public_key, name) select '\\x01', account_id, '\\x01', 'Key' from account_role where role = 'admin' limit 1",
    );
    const holder = await client.query("select phone_hash from account join passkey on account_id = account.id");
    const phone = ["9876543210", "9876543211"].find((number) =>
      keyedHash(`+91${number}`).equals(holder.rows[0].phone_hash),
    )!;
    await expect(run("passkey-reset", phone, "Asha Rao", "asha rao")).rejects.toThrow();
    expect((await client.query("select 1 from passkey")).rowCount).toBe(1);
    expect(await run("passkey-reset", phone, "Asha Rao", "Vikram Das")).toContain("removed");
    expect(await run("rotate")).toContain("Partner keys not used since the change of HASH_KEY: 0.");
    expect((await client.query("select 1 from passkey")).rowCount).toBe(0);
    const { rows: reset } = await client.query("select details from audit_event where action = 'passkey.reset'");
    expect(reset).toEqual([{ details: { decidedBy: ["Asha Rao", "Vikram Das"] } }]);
    expect(await run("passkey-reset", phone, "Asha Rao", "Vikram Das")).toContain("Nothing changed");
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
