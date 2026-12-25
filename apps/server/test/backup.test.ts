import { randomBytes } from "node:crypto";
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { backup, listBackups, makeBackupKeys, restore } from "../src/backup.ts";
import { listDeletions } from "../src/clock.ts";
import { encrypt, encryptFile, keyedHash } from "../src/crypto.ts";
import { connect } from "../src/db.ts";
import { prepareJobs } from "../src/jobs.ts";
import { migrate } from "../src/migrate.ts";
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
}, 60_000);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});
afterAll(async () => {
  for (const name of made) await admin.query(`drop database if exists ${name} with (force)`);
  await admin.end();
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
}, 60_000);

test("everything comes back the same in an empty database", { timeout: 60_000 }, async () => {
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
  await ask(
    source,
    "insert into system_run (name, marker) values ('deletions', now()::text) on conflict (name) do update set marker = excluded.marker",
  );
  // The folder is new, so the marker of another one does not count.
  await listDeletions(db, place);
  const file = join(place, "deleted", long.id);
  expect((await stat(file)).size).toBe(0);
  await rm(file);
  await listDeletions(db, place);
  await expect(stat(file)).rejects.toThrow();
  await db.destroy();
  await rm(place, { recursive: true, force: true });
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
  const { id } = await run();
  await ask(source, "update account set status = 'deleted', deleted_at = now(), phone_hash = null where id = $1", [
    late.id,
  ]);
  const db = connect(url(source), 1);
  await listDeletions(db, dir);
  await db.destroy();
  const { name, done } = await bring({ id });
  expect(done.deletedAgain).toBe(1);
  expect(
    await ask(
      name,
      `select a.status, a.display_name, a.phone_hash, s.revoked_at is not null as ended,
         (select count(*)::int from nominee where account_id = a.id) as nominees
       from account a join session s on s.account_id = a.id where a.id = $1`,
      [late.id],
    ),
  ).toEqual([{ status: "deleted", display_name: "Deleted user", phone_hash: null, ended: true, nominees: 0 }]);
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
