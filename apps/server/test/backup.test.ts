import { randomBytes } from "node:crypto";
import { appendFile, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { backup, listBackups, makeBackupKeys, missingRights, restore } from "../src/backup.ts";
import { listDeletions } from "../src/clock.ts";
import { encrypt, encryptFile, keyedHash } from "../src/crypto.ts";
import { connect } from "../src/db.ts";
import { HELD, MARKER, removeOrHold } from "../src/file-hold.ts";
import { prepareJobs } from "../src/jobs.ts";
import { migrate } from "../src/migrate.ts";
import { folderStore } from "../src/object-store.ts";
import { seed } from "../src/seed.ts";
import { PORT } from "./setup.ts";

const url = (name: string) => `postgres://owner:dev-only@localhost:${PORT}/${name}`;
const made: string[] = [];
const keys = makeBackupKeys();
let folder: string;
let admin: pg.Client;
let source: string;
let files: string;
let dir: string;
let accountId: string;
let paperId: string;
let mediaId: string;

async function database() {
  const name = `backup_${randomBytes(4).toString("hex")}`;
  await admin.query(`create database ${name}`);
  made.push(name);
  return name;
}
async function ask(name: string, text: string, values: unknown[] = []) {
  const client = new pg.Client({ connectionString: url(name) });
  await client.connect();
  try {
    return (await client.query(text, values)).rows;
  } finally {
    await client.end();
  }
}
/** Every row of every table, except the list of migrations, which notes when each one ran. */
async function everything(name: string) {
  const tables = await ask(
    name,
    "select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migration' order by 1",
  );
  const rows: Record<string, unknown[]> = {};
  for (const { tablename } of tables) {
    rows[tablename] = await ask(name, `select t::text as row from "${tablename}" t order by 1`);
  }
  return rows;
}
const run = (days = 35) => backup({ ownerUrl: url(source), dir, publicKey: keys.publicKey, filesDir: files, days });
const bring = async (more: object = {}) => {
  const name = await database();
  const filesDir = join(folder, name);
  const done = await restore({ ownerUrl: url(name), dir, privateKey: keys.privateKey, filesDir, ...more });
  return { name, filesDir, done };
};

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "marketplace-backup-"));
  files = join(folder, "files");
  dir = join(folder, "backups");
  admin = new pg.Client({ connectionString: url("postgres") });
  await admin.connect();
  source = await database();
  await migrate(url(source));
  await prepareJobs(url(source));
  await seed(url(source), true);
  const phone = "+919111111111";
  accountId = (
    await ask(
      source,
      "insert into account (phone_hash, phone_encrypted, display_name) values ($1, $2, 'रीता \\ \"tab\t') returning id",
      [keyedHash(phone), encrypt(phone)],
    )
  )[0].id;
  await ask(
    source,
    "insert into consent (account_id, purpose, notice_version, language, given) values ($1, 'service', '1', 'hi', true)",
    [accountId],
  );
  await ask(source, "insert into audit_event (action, subject_type, details) values ('a', 'b', '{\"x\": [1, null]}')");
  paperId = (
    await ask(
      source,
      "insert into document (account_id, kind, storage_key, state) values ($1, 'title', 'private/deed', 'ready') returning id",
      [accountId],
    )
  )[0].id;
  const waiting = await ask(
    source,
    "insert into document (account_id, kind, storage_key, state) values ($1, 'title', 'private/new', 'checking') returning id",
    [accountId],
  );
  mediaId = waiting[0].id;
  await mkdir(join(files, "private"), { recursive: true });
  await mkdir(join(files, "public", "a"), { recursive: true });
  await writeFile(join(files, "private", "deed"), encryptFile(Buffer.from("the deed")));
  await writeFile(join(files, "public", "a", "480.webp"), randomBytes(300_000));
  await writeFile(join(files, "public", "a", "empty"), "");
}, 120_000);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});
afterAll(async () => {
  for (const name of made) await admin.query(`drop database if exists ${name} with (force)`);
  await admin.end();
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
}, 180_000);

test("everything comes back the same in an empty database", { timeout: 120_000 }, async () => {
  // Taken before, because a backup notes its own run after it has read the tables.
  const before = await everything(source);
  const first = await run();
  expect(first.files).toBe(3);
  // The names in the folder and its contents tell nothing.
  const stored = await readFile(join(dir, "runs", first.id, "account"));
  expect(stored.includes(Buffer.from("रीता"))).toBe(false);

  const { name, filesDir, done } = await bring();
  expect(done).toMatchObject({ id: first.id, files: 3 });
  expect(Object.keys(before)).toHaveLength(first.tables);
  expect(await everything(name)).toEqual(before);
  const applied = "select name, checksum from schema_migration order by name";
  expect(await ask(name, applied)).toEqual(await ask(source, applied));
  expect(await readFile(join(filesDir, "public", "a", "480.webp"))).toEqual(
    await readFile(join(files, "public", "a", "480.webp")),
  );
  expect((await readFile(join(filesDir, "public", "a", "empty"))).length).toBe(0);
  // New rows continue after the old numbers, history is protected again, and unfinished checks start again.
  const [next] = await ask(name, "insert into audit_event (action, subject_type) values ('c', 'd') returning id");
  expect(Number(next.id)).toBe(2);
  await expect(ask(name, "update audit_event set action = 'x'")).rejects.toThrow();
  const jobs = await ask(name, "select data from pgboss.job where name = 'document.process'");
  expect(jobs).toEqual([{ data: { documentId: mediaId } }]);
  // It never writes over data that is in use.
  await expect(
    restore({ ownerUrl: url(name), dir, privateKey: keys.privateKey, filesDir: join(folder, "other") }),
  ).rejects.toThrow("not empty");
});

test("a deletion is listed however long the worker was away, and only once", async () => {
  const [long] = await ask(
    source,
    "insert into account (display_name, status, deleted_at) values ('Long gone', 'deleted', now() - interval '20 days') returning id",
  );
  const place = await mkdtemp(join(tmpdir(), "marketplace-list-"));
  const db = connect(url(source), 1);
  // A folder that no backup was made in is not the mounted one.
  await expect(listDeletions(db, place)).rejects.toThrow("not a backup folder");
  expect(await readdir(place)).toEqual([]);
  await mkdir(join(place, "runs"));
  await listDeletions(db, place);
  const file = join(place, "deleted", long.id);
  expect((await stat(file)).size).toBe(0);
  await rm(file);
  await listDeletions(db, place);
  await expect(stat(file)).rejects.toThrow();
  // What was written elsewhere does not count for this folder.
  const other = await mkdtemp(join(tmpdir(), "marketplace-list-"));
  await mkdir(join(other, "runs"));
  await listDeletions(db, other);
  expect(await readdir(join(other, "deleted"))).toContain(long.id);
  await rm(other, { recursive: true, force: true });
  await db.destroy();
  await rm(place, { recursive: true, force: true });
});

test("an owner without the rights for a recovery is told the commands", async () => {
  const client = new pg.Client({ connectionString: url(source) });
  await client.connect();
  try {
    expect(await missingRights(client)).toEqual([]);
    await client.query("begin");
    await client.query("create role plain_owner; set local role plain_owner");
    const commands = await missingRights(client);
    expect(commands).toEqual([
      "grant set on parameter session_replication_role to plain_owner",
      "grant pg_read_all_stats to plain_owner",
    ]);
    await client.query(`reset role; ${commands.join("; ")}; set local role plain_owner`);
    expect(await missingRights(client)).toEqual([]);
    await client.query("set local session_replication_role = replica");
  } finally {
    await client.query("rollback");
    await client.end();
  }
});

test("an account deleted after the backup is deleted again", { timeout: 60_000 }, async () => {
  const [late] = await ask(
    source,
    "insert into account (phone_hash, display_name) values ('late', 'Leaves soon') returning id",
  );
  await ask(source, "insert into nominee values ($1, 'A', 'B', 'x')", [late.id]);
  await ask(
    source,
    "insert into session (account_id, token_hash, expires_at) values ($1, 'late', now() + interval '1 day')",
    [late.id],
  );
  const [offer] = await ask(
    source,
    `with p as (insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft)
       select 'home', 'CG', id, 'Lane 9, Shankar Nagar', '492007', latitude, longitude, 'map', 900 from locality limit 1 returning id)
     insert into offer (property_id, seller_id, intent, seller_role, status, price_paise, authority_checked_at, rule_set_id,
         published_at, availability_confirmed_at)
       select p.id, $1, 'sale', 'owner', 'live', 100, now(), (select id from state_rule_set limit 1), now(), now() from p
     returning id, property_id`,
    [late.id],
  );
  await ask(source, "delete from search_change");
  const { id } = await run();
  await ask(source, "update account set status = 'deleted', deleted_at = now(), phone_hash = null where id = $1", [
    late.id,
  ]);
  // The one restored is an older one.
  await run();
  const db = connect(url(source), 1);
  await listDeletions(db, dir);
  await db.destroy();
  const { name, done } = await bring({ id });
  expect(done.deletedAgain).toBe(1);
  expect(
    await ask(
      name,
      `select a.delete_after <= now() as due, a.display_name, a.phone_hash <> 'late' as replaced,
         s.revoked_at is not null as ended
       from account a join session s on s.account_id = a.id where a.id = $1`,
      [late.id],
    ),
  ).toEqual([{ due: true, display_name: "Deleted user", replaced: true, ended: true }]);
  // The end is in the history, from which its papers are kept for a year, and the search is told.
  const last = "select to_status from offer_event where offer_id = $1 order by id desc limit 1";
  expect(await ask(name, last, [offer.id])).toEqual([{ to_status: "closed" }]);
  const told = "select 1 as told from search_change where property_id = $1 limit 1";
  expect(await ask(name, told, [offer.property_id])).toEqual([{ told: 1 }]);
});

test("damage, a wrong key and an unfinished backup are refused", { timeout: 60_000 }, async () => {
  const { id } = await run();
  await expect(bring({ privateKey: makeBackupKeys().privateKey })).rejects.toThrow();

  const table = join(dir, "runs", id, "account");
  const good = await readFile(table);
  const bad = Buffer.from(good);
  bad[bad.length - 40]! ^= 1;
  await writeFile(table, bad);
  await expect(bring({ id })).rejects.toThrow("account is damaged");
  // A true file in the wrong place is noticed too.
  await writeFile(table, await readFile(join(dir, "runs", id, "consent")));
  await expect(bring({ id })).rejects.toThrow("account is damaged");
  await writeFile(table, good);

  await rm(join(dir, "runs", id, "manifest"));
  expect(await listBackups(dir)).not.toContain(id);
  await expect(bring({ id })).rejects.toThrow();
});

test("a file is copied once, and old backups go with the files only they need", { timeout: 60_000 }, async () => {
  await writeFile(join(files, "public", "a", "gone.webp"), "short life");
  const old = await run();
  const objects = () => readdir(join(dir, "objects"));
  expect(await objects()).toHaveLength(4);
  await rm(join(files, "public", "a", "gone.webp"));
  const long = new Date(Date.now() - 40 * 86_400_000);
  await utimes(join(dir, "runs", old.id), long, long);
  for (const name of await readdir(join(dir, "runs"))) await utimes(join(dir, "runs", name), long, long);
  await appendFile(join(files, "public", "a", "480.webp"), "");
  const next = await run();
  expect(next.removed).toBeGreaterThan(0);
  expect(await listBackups(dir)).toEqual([next.id]);
  expect(await objects()).toHaveLength(3);
  const [noted] = await ask(source, "select details from system_run where name = 'backup'");
  expect(noted.details.id).toBe(next.id);
});

const noted = async () => (await ask(source, "select ran_at, error, details from system_run where name = 'backup'"))[0];

test("a file removed or moved during a backup is still in it, and is gone afterwards", {
  timeout: 60_000,
}, async () => {
  const gone = join(files, "public", "a", "removed.webp");
  const moved = join(files, "public", "a", "moved.webp");
  await writeFile(gone, "removed meanwhile");
  await writeFile(moved, "moved meanwhile");
  const made = await backup({
    ownerUrl: url(source),
    dir,
    publicKey: keys.publicKey,
    filesDir: files,
    days: 35,
    beforeFiles: async () => {
      // Nobody waits: the place is free at once.
      await removeOrHold(files, gone);
      await expect(stat(gone)).rejects.toThrow();
      await rename(moved, join(files, "private", "moved.webp"));
      await expect(run()).rejects.toThrow("already running");
    },
  });
  await expect(stat(join(files, HELD))).rejects.toThrow();
  await expect(stat(join(files, MARKER))).rejects.toThrow();
  const { filesDir } = await bring({ id: made.id });
  expect(await readFile(join(filesDir, "public", "a", "removed.webp"), "utf8")).toBe("removed meanwhile");
  expect(await readFile(join(filesDir, "private", "moved.webp"), "utf8")).toBe("moved meanwhile");
  await rm(join(files, "private", "moved.webp"));
});

test("a mark left by a stopped backup holds nothing back for long", async () => {
  const path = join(files, "public", "a", "stale.webp");
  await writeFile(path, "x");
  await writeFile(join(files, MARKER), "");
  const long = new Date(Date.now() - 3_600_000);
  await utimes(join(files, MARKER), long, long);
  await removeOrHold(files, path);
  await expect(stat(path)).rejects.toThrow();
  await expect(stat(join(files, HELD))).rejects.toThrow();
  await rm(join(files, MARKER));
});

test("a file that grows during the backup comes back, and uploads are left out", { timeout: 60_000 }, async () => {
  const shared = join(folder, "shared");
  await mkdir(join(shared, "public", "a"), { recursive: true });
  await writeFile(join(shared, "public", "a", "grows.webp"), "first");
  await mkdir(join(files, "incoming"), { recursive: true });
  await writeFile(join(files, "incoming", "half"), "on its way");
  const store = folderStore(shared);
  const made = await backup({
    ownerUrl: url(source),
    dir,
    publicKey: keys.publicKey,
    filesDir: files,
    days: 35,
    store: {
      ...store,
      // The file grows after its size was listed and before it is read.
      async *list() {
        for await (const entry of store.list()) {
          if (entry.key.endsWith("grows.webp")) await appendFile(join(shared, entry.key), " and more");
          yield entry;
        }
      },
    },
  });
  const { filesDir } = await bring({ id: made.id });
  expect(await readFile(join(filesDir, "public", "a", "grows.webp"), "utf8")).toContain("first and more");
  await expect(stat(join(filesDir, "incoming", "half"))).rejects.toThrow();
  await rm(join(files, "incoming"), { recursive: true });
});

test("files the database names and nobody has are listed, and the result is noted for the monitoring", {
  timeout: 60_000,
}, async () => {
  const [lost] = await ask(
    source,
    "insert into document (account_id, kind, storage_key, state) values ($1, 'title', 'private/lost', 'ready') returning id",
    [accountId],
  );
  await ask(
    source,
    `insert into listing_import (account_id, file_name, file_hash, rows_total, archive_key, archive_ready)
     values ($1, 'a.csv', 'a', 1, 'private/imports/lost', true), ($1, 'b.csv', 'b', 1, 'private/imports/waits', false)`,
    [accountId],
  );
  // Kept for an open case after the account was deleted.
  const [kept] = await ask(
    source,
    `with p as (insert into property (type, state_code, locality_id, typed_address, pin_code, latitude, longitude, location_from, area_sqft)
       select 'home', 'CG', id, 'Lane 4, Shankar Nagar', '492007', latitude, longitude, 'map', 900 from locality limit 1 returning id),
     o as (insert into offer (property_id, seller_id, intent, seller_role, status) select id, $1, 'sale', 'owner', 'closed' from p returning id),
     n as (select gen_random_uuid() as id)
     insert into media (id, offer_id, kind, state, rejected_reason, variants)
       select n.id, o.id, 'photo', 'rejected', 'account_deleted',
         jsonb_build_array(jsonb_build_object('url', '/v1/files/' || n.id || '/480.webp')) from o, n
     returning id, offer_id`,
    [accountId],
  );
  const made = await run();
  expect(made.missing).toContain("private/lost");
  expect(made.missing).toContain("private/imports/lost");
  expect(made.missing).not.toContain("private/imports/waits");
  expect(made.missing).toContain(`public/${kept.id}/480.webp`);
  expect(made.missing).not.toContain("private/deed");
  const good = await noted();
  expect(good.details).toMatchObject({ id: made.id, result: "files missing", missing: made.missing.length });
  expect(good.details.bytes).toBeGreaterThan(300_000);
  expect(good.details.seconds).toBeGreaterThanOrEqual(0);

  await expect(
    backup({
      ownerUrl: url(source),
      dir,
      publicKey: keys.publicKey,
      filesDir: files,
      days: 35,
      beforeFiles: () => Promise.reject(new Error("the disk is gone")),
    }),
  ).rejects.toThrow("the disk is gone");
  const failed = await noted();
  // The age still counts from the last good one.
  expect(failed.ran_at).toEqual(good.ran_at);
  expect(failed).toMatchObject({ error: "the disk is gone", details: { id: made.id, result: "failed" } });
  await expect(stat(join(files, MARKER))).rejects.toThrow();
  await ask(source, "delete from document where id = $1", [lost.id]);
  await ask(source, "delete from listing_import");
  await ask(source, "delete from media where id = $1", [kept.id]);
});

test("a restore that stops after any step goes on from there", { timeout: 240_000 }, async () => {
  const before = await everything(source);
  const { id } = await run();
  const name = await database();
  const filesDir = join(folder, name);
  const stopped: string[] = [];
  const again = () =>
    restore({
      ownerUrl: url(name),
      dir,
      privateKey: keys.privateKey,
      filesDir,
      id,
      after: (step) => {
        stopped.push(step);
        throw new Error("stopped");
      },
    });
  let done: Awaited<ReturnType<typeof again>> | undefined;
  while (!done) {
    done = await again().catch((error) => {
      if (error.message !== "stopped") throw error;
      return undefined;
    });
  }
  // Each step ran once.
  expect(new Set(stopped).size).toBe(stopped.length);
  expect(stopped).toEqual(
    expect.arrayContaining(["begun", "schema", "emptied", "table account", "sequences", "files", "deletions"]),
  );
  // Accounts from the list of deletions are the one intended difference.
  const after = await everything(name);
  expect(after.consent).toEqual(before.consent);
  expect(after.document).toEqual(before.document);
  expect(after.audit_event).toEqual(before.audit_event);
  expect(await readFile(join(filesDir, "private", "deed"))).toEqual(await readFile(join(files, "private", "deed")));
  expect(await ask(name, "select 1 from pg_namespace where nspname = 'restore'")).toEqual([]);
  await expect(again()).rejects.toThrow("not empty");
});

test("keys are changed in place past a damaged value, and a second run finds nothing left", {
  timeout: 60_000,
}, async () => {
  const development = "0123456789abcdef".repeat(4);
  vi.stubEnv("DATA_KEY", "a".repeat(64));
  vi.stubEnv("DATA_KEYS_OLD", development);
  vi.stubEnv("HASH_KEY", "b".repeat(64));
  vi.stubEnv("HASH_KEYS_OLD", development);
  vi.stubEnv("FILES_DIR", files);
  vi.resetModules();
  const { rotate } = await import("../src/rotate.ts");
  const fresh = await import("../src/crypto.ts");
  expect(await rotate(url(source))).toEqual({ contacts: 1, papers: 1, missing: 0, unreadable: 1 });
  expect(await rotate(url(source))).toEqual({ contacts: 0, papers: 0, missing: 0, unreadable: 1 });

  const [row] = await ask(source, "select phone_hash, phone_encrypted from account where id = $1", [accountId]);
  expect(fresh.needsNewKey(row.phone_encrypted)).toBe(false);
  expect(fresh.decrypt(row.phone_encrypted)).toBe("+919111111111");
  expect(row.phone_hash.equals(fresh.keyedHash("+919111111111"))).toBe(true);
  const paper = await readFile(join(files, "private", "deed"));
  expect(fresh.decryptFile(paper).toString()).toBe("the deed");
  expect(paperId).toBeTruthy();
});
