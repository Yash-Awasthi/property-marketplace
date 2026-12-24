import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import pg from "pg";
import { from as copyFrom, to as copyTo } from "pg-copy-streams";
import { mediaJob, prepareJobs, startJobs, stopJobs } from "./jobs.ts";
import { migrate } from "./migrate.ts";

const MARK = Buffer.from("NKB1");
const PADDING = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" } as const;
const WRAPPED = 512;
const HEAD = MARK.length + WRAPPED + 12;
const TAG = 16;
const DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

interface Manifest {
  id: string;
  migrations: { name: string; checksum: string }[];
  tables: { name: string; columns: string[]; rows: number }[];
  sequences: { name: string; value: string }[];
  files: { path: string; object: string; size: number }[];
}

/** The public half goes to the server. The private half opens every backup and stays offline. */
export function makeBackupKeys() {
  const pair = generateKeyPairSync("rsa", {
    modulusLength: 4096,
    publicKeyEncoding: { type: "spki", format: "der" },
    privateKeyEncoding: { type: "pkcs8", format: "der" },
  });
  return { publicKey: pair.publicKey.toString("base64"), privateKey: pair.privateKey.toString("base64") };
}
const publicKey = (text: string) => createPublicKey({ key: Buffer.from(text, "base64"), format: "der", type: "spki" });
const privateKey = (text: string) =>
  createPrivateKey({ key: Buffer.from(text, "base64"), format: "der", type: "pkcs8" });

/**
 * Each file has its own random key, locked with the public key. The name is part of what is
 * checked, so files cannot be exchanged. A file gets its real name only when it is complete.
 */
async function lockTo(path: string, name: string, key: KeyObject, source: Readable, ...steps: Transform[]) {
  const secret = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  cipher.setAAD(Buffer.from(name));
  await mkdir(dirname(path), { recursive: true });
  const part = `${path}.part`;
  const out = createWriteStream(part, { flush: true });
  out.write(Buffer.concat([MARK, publicEncrypt({ key, ...PADDING }, secret), iv]));
  const seal = new Transform({
    transform: (chunk, _encoding, done) => done(null, chunk),
    flush(done) {
      this.push(cipher.getAuthTag());
      done();
    },
  });
  await pipeline([source, ...steps, cipher, seal, out]);
  await rename(part, path);
}

/** Nothing opened may be used before this ends, because the check comes last. */
async function openFrom(path: string, name: string, key: KeyObject, target: string) {
  const { size } = await stat(path);
  const file = await open(path);
  const head = Buffer.alloc(HEAD);
  const tag = Buffer.alloc(TAG);
  await file.read(head, 0, HEAD, 0);
  await file.read(tag, 0, TAG, size - TAG);
  await file.close();
  if (size < HEAD + TAG || !head.subarray(0, MARK.length).equals(MARK)) throw new Error(`${name} is damaged`);
  const secret = privateDecrypt({ key, ...PADDING }, head.subarray(MARK.length, MARK.length + WRAPPED));
  const decipher = createDecipheriv("aes-256-gcm", secret, head.subarray(MARK.length + WRAPPED));
  decipher.setAAD(Buffer.from(name)).setAuthTag(tag);
  await mkdir(dirname(target), { recursive: true });
  const body = size === HEAD + TAG ? Readable.from([]) : createReadStream(path, { start: HEAD, end: size - TAG - 1 });
  try {
    await pipeline(body, decipher, createWriteStream(target, { flush: true }));
  } catch (error) {
    await rm(target, { force: true });
    throw new Error(`${name} is damaged`, { cause: error });
  }
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

async function* walk(folder: string): AsyncGenerator<string> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** Finished backups only, oldest first. */
export async function listBackups(dir: string): Promise<string[]> {
  const names = (await readdir(join(dir, "runs")).catch(() => [])).sort();
  const done = await Promise.all(names.map((name) => exists(join(dir, "runs", name, "manifest"))));
  return names.filter((_, index) => done[index]);
}

export async function backup(options: {
  ownerUrl: string;
  dir: string;
  publicKey: string;
  filesDir: string;
  days: number;
}) {
  const key = publicKey(options.publicKey);
  const id = new Date().toISOString().replace(/[:.]/g, "-");
  const run = join(options.dir, "runs", id);
  await mkdir(join(options.dir, "objects"), { recursive: true });
  await mkdir(run, { recursive: true });

  const client = new pg.Client({ connectionString: options.ownerUrl });
  await client.connect();
  try {
    await client.query("begin isolation level repeatable read read only");
    const { rows: migrations } = await client.query("select name, checksum from schema_migration order by name");
    const { rows: columns } = await client.query<{ name: string; columns: string[] }>(`
      select c.relname as name, array_agg(a.attname::text order by a.attnum) as columns
      from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'schema_migration'
      group by c.relname order by c.relname`);
    const manifest: Manifest = { id, migrations, tables: [], sequences: [], files: [] };
    for (const table of columns) {
      const rows = client.query(copyTo(`copy ${quote(table.name)} (${table.columns.map(quote).join(", ")}) to stdout`));
      await lockTo(join(run, table.name), `${id}/${table.name}`, key, rows, createGzip());
      manifest.tables.push({ ...table, rows: rows.rowCount });
    }
    const { rows: sequences } = await client.query(
      "select sequencename as name, last_value::text as value from pg_sequences where schemaname = 'public' and last_value is not null",
    );
    manifest.sequences = sequences;
    await client.query("commit");

    // Files never change after they are written, so the same path, size and time is the same file.
    const root = resolve(options.filesDir);
    for await (const path of walk(root)) {
      const info = await stat(path).catch(() => null);
      if (!info) continue;
      const name = relative(root, path).split(sep).join("/");
      const object = createHash("sha256")
        .update(`${name}|${info.size}|${Math.floor(info.mtimeMs)}`)
        .digest("hex");
      const target = join(options.dir, "objects", object);
      try {
        if (!(await exists(target))) await lockTo(target, object, key, createReadStream(path));
        manifest.files.push({ path: name, object, size: info.size });
      } catch (error) {
        // Cleaning may remove a file while the backup runs.
        if ((error as { code?: string }).code !== "ENOENT") throw error;
        await rm(`${target}.part`, { force: true });
      }
    }
    // Readable without the private key, so old files can be cleaned. The names say nothing.
    await writeFile(join(run, "objects"), manifest.files.map((file) => file.object).join("\n"), { flush: true });
    await lockTo(join(run, "manifest"), `${id}/manifest`, key, Readable.from([JSON.stringify(manifest)]), createGzip());

    const removed = await prune(options.dir, options.days);
    await client.query(
      `insert into system_run (name, ran_at, details) values ('backup', now(), $1)
       on conflict (name) do update set ran_at = now(), details = excluded.details`,
      [JSON.stringify({ id, tables: manifest.tables.length, files: manifest.files.length })],
    );
    return { id, tables: manifest.tables.length, files: manifest.files.length, removed };
  } finally {
    await client.end();
  }
}

/** Removes old and unfinished backups, then every file no kept backup needs. The newest finished one always stays. */
export async function prune(dir: string, days: number): Promise<number> {
  const finished = await listBackups(dir);
  const newest = finished.at(-1);
  const limit = Date.now() - days * DAY;
  let removed = 0;
  const kept: string[] = [];
  for (const name of await readdir(join(dir, "runs"))) {
    const path = join(dir, "runs", name);
    const made = (await stat(path)).mtimeMs;
    const old = finished.includes(name) ? made < limit : made < Date.now() - DAY;
    if (old && name !== newest) {
      await rm(path, { recursive: true, force: true });
      removed++;
    } else kept.push(path);
  }
  const needed = new Set<string>();
  for (const path of kept) {
    const names = await readFile(join(path, "objects"), "utf8").catch(() => null);
    // A backup still being made has no list yet, so nothing may be judged as unused.
    if (names === null) return removed;
    for (const name of names.split("\n")) needed.add(name);
  }
  const listed = join(dir, "deleted");
  for (const name of await readdir(listed).catch(() => [])) {
    // No kept backup is older than this deletion any more.
    if ((await stat(join(listed, name))).mtimeMs < limit - 30 * DAY) await rm(join(listed, name), { force: true });
  }
  for (const name of await readdir(join(dir, "objects"))) {
    if (!needed.has(name)) await rm(join(dir, "objects", name), { force: true });
  }
  return removed;
}

export async function restore(options: {
  ownerUrl: string;
  dir: string;
  privateKey: string;
  filesDir: string;
  id?: string;
}) {
  const key = privateKey(options.privateKey);
  const id = options.id ?? (await listBackups(options.dir)).at(-1);
  if (!id) throw new Error("There is no finished backup in this folder");
  const run = join(options.dir, "runs", id);
  const files = resolve(options.filesDir);
  if ((await readdir(files).catch(() => [])).length) throw new Error("The files folder is not empty");

  const work = join(dirname(files), `.restore-${randomBytes(6).toString("hex")}`);
  const client = new pg.Client({ connectionString: options.ownerUrl });
  await client.connect();
  try {
    const { rows: used } = await client.query("select to_regclass('public.account') is not null as used");
    if (used[0].used) throw new Error("The database is not empty");

    const list = join(work, "manifest");
    await openFrom(join(run, "manifest"), `${id}/manifest`, key, list);
    const chunks: Buffer[] = [];
    for await (const chunk of createReadStream(list).pipe(createGunzip())) chunks.push(chunk as Buffer);
    const manifest = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Manifest;

    // Everything is opened and checked before the first row is written.
    for (const { name } of manifest.tables) {
      await openFrom(join(run, name), `${id}/${name}`, key, join(work, "tables", name));
    }
    for (const file of manifest.files) {
      const target = resolve(work, "files", file.path);
      if (!target.startsWith(resolve(work, "files") + sep)) throw new Error(`${file.path} leaves the files folder`);
      await openFrom(join(options.dir, "objects", file.object), file.object, key, target);
      if ((await stat(target)).size !== file.size) throw new Error(`${file.path} is damaged`);
    }

    await migrate(options.ownerUrl, manifest.migrations.at(-1)!.name);
    const { rows: applied } = await client.query("select name, checksum from schema_migration order by name");
    if (JSON.stringify(applied) !== JSON.stringify(manifest.migrations)) {
      throw new Error("The backup was made with other migrations than this version has");
    }
    await client.query("begin");
    // Rules that write history or refuse old rows must not run again on rows that already passed them.
    await client.query("set local session_replication_role = replica");
    await client.query(`truncate ${manifest.tables.map((table) => quote(table.name)).join(", ")}`);
    for (const table of manifest.tables) {
      const into = client.query(
        copyFrom(`copy ${quote(table.name)} (${table.columns.map(quote).join(", ")}) from stdin`),
      );
      await pipeline(createReadStream(join(work, "tables", table.name)), createGunzip(), into);
      if (into.rowCount !== table.rows) {
        throw new Error(`${table.name} has ${into.rowCount} rows instead of ${table.rows}`);
      }
    }
    for (const { name, value } of manifest.sequences) {
      await client.query("select setval(quote_ident($1)::regclass, $2::bigint)", [name, value]);
    }
    // People who deleted their account after this backup stay deleted.
    const listed = (await readdir(join(options.dir, "deleted")).catch(() => [])).filter((name) => UUID.test(name));
    const { rowCount: deletedAgain } = await client.query(
      `with gone as (
         update account set status = 'deleted', deleted_at = now(), display_name = 'Deleted user', phone_hash = null, email_hash = null
         where id = any($1::uuid[]) and status <> 'deleted' returning id
       ), closed as (
         update offer set status = 'closed', closed_reason = 'account deleted', updated_at = now()
         where seller_id in (select id from gone) and status in ('draft', 'checking', 'live', 'paused')
       ), ended as (
         update session set revoked_at = now() where account_id in (select id from gone) and revoked_at is null
       ), named as (delete from nominee where account_id in (select id from gone))
       select id from gone`,
      [listed],
    );
    await client.query("commit");

    await migrate(options.ownerUrl);
    await prepareJobs(options.ownerUrl);
    await mkdir(join(work, "files"), { recursive: true });
    await rm(files, { recursive: true, force: true });
    await rename(join(work, "files"), files);

    // Waiting jobs are not in a backup. File checks that were not finished start again.
    const boss = await startJobs(options.ownerUrl);
    const { rows: media } = await client.query("select id, kind from media where state = 'checking'");
    const { rows: papers } = await client.query("select id from document where state = 'checking'");
    for (const row of media) await boss.send(mediaJob(row.kind), { mediaId: row.id });
    for (const row of papers) await boss.send("document.process", { documentId: row.id });
    await stopJobs();
    return { id, tables: manifest.tables.length, files: manifest.files.length, deletedAgain: deletedAgain ?? 0 };
  } finally {
    await client.end();
    await rm(work, { recursive: true, force: true });
  }
}
