import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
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

describe("a backup by the commands", () => {
  const [from, to] = ["manage_from", "manage_to"];
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), "marketplace-manage-"));
    for (const name of [from, to]) await main.query(`create database ${name}`);
  });
  afterAll(async () => {
    for (const name of [from, to]) await main.query(`drop database ${name} with (force)`);
    await rm(folder, { recursive: true, force: true });
  });
  const places = async (database: string) => {
    const client = new pg.Client({ connectionString: url(database) });
    await client.connect();
    const { rows } = await client.query("select count(*)::int as count from locality");
    await client.end();
    return rows[0].count as number;
  };

  test("comes back in an empty database, and not with another key", { timeout: 180_000 }, async () => {
    const keysOf = async () => {
      const said = await run("backup-keys");
      // The private one is kept by people, so it says so.
      expect(said).toContain("Keep the next line offline, with two people.");
      const key = (name: string) => new RegExp(`^${name}=(\\S+)$`, "m").exec(said)![1]!;
      return { BACKUP_PUBLIC_KEY: key("BACKUP_PUBLIC_KEY"), BACKUP_PRIVATE_KEY: key("BACKUP_PRIVATE_KEY") };
    };
    const [{ BACKUP_PUBLIC_KEY, BACKUP_PRIVATE_KEY }, other] = await Promise.all([keysOf(), keysOf()]);
    const at = (database: string, files: string) => ({
      OWNER_DATABASE_URL: url(database),
      BACKUP_DIR: join(folder, "backups"),
      FILES_DIR: join(folder, files),
    });
    const source = { ...at(from, "files"), BACKUP_PUBLIC_KEY };
    await runWith(source, "migrate");
    await runWith(source, "prepare");
    const kept = await places(from);
    expect(kept).toBeGreaterThan(0);

    await expect(runWith({ ...source, BACKUP_PUBLIC_KEY: "" }, "backup")).rejects.toThrow("Set BACKUP_DIR");
    const [, id] = /^Backup (\S+): \d+ tables, 0 files\. Old backups removed: 0$/m.exec(
      await runWith(source, "backup"),
    )!;
    const target = at(to, "files-back");
    await expect(runWith(target, "restore")).rejects.toThrow("Set BACKUP_DIR and BACKUP_PRIVATE_KEY");
    await expect(
      runWith({ ...target, BACKUP_PRIVATE_KEY: other.BACKUP_PRIVATE_KEY }, "restore", id!),
    ).rejects.toThrow();
    const said = await runWith({ ...target, BACKUP_PRIVATE_KEY }, "restore", id!);
    expect(said).toContain(`Restored ${id}`);
    expect(said).toContain("Every check passed.");
    expect(await places(to)).toBe(kept);
  });

  test("looking changes nothing, and says so", { timeout: 60_000 }, async () => {
    const env = { OWNER_DATABASE_URL: url(from), FILES_DIR: join(folder, "files") };
    const [old, cards, texts] = await Promise.all([
      runWith(env, "retention"),
      runWith({ ...env, READ_PICTURES: "on" }, "stored-cards"),
      runWith(env, "sms-texts"),
    ]);
    expect(old).toContain("Nothing was deleted.");
    expect(cards).toContain('Nothing was changed. "stored-cards delete" does it.');
    await expect(runWith(env, "stored-cards")).rejects.toThrow("Set READ_PICTURES=on");
    const deleted = await runWith({ ...env, READ_PICTURES: "on" }, "stored-cards", "delete");
    expect(deleted).not.toContain("Nothing was changed");
    // Each text is registered with the phone companies under its name.
    expect(texts.trim().split("\n").length).toBeGreaterThan(3);
    for (const line of texts.trim().split("\n")) expect(line).toMatch(/^[a-z_]+: \S/);
  });
});

test("a command that cannot run says what is missing and ends as failed", async () => {
  await expect(run()).rejects.toThrow("Use: keys, backup-keys, migrate");
  await expect(run("deploy")).rejects.toThrow("Use: keys, backup-keys, migrate");
  await expect(run("move-files")).rejects.toThrow("Set the STORE_ settings first");
  await expect(runWith({ OWNER_DATABASE_URL: "" }, "migrate")).rejects.toThrow("Set OWNER_DATABASE_URL");
});
