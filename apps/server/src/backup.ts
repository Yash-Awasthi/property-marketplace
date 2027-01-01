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
import { dirname, join, resolve, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import pg from "pg";
import { from as copyFrom, to as copyTo } from "pg-copy-streams";
import { HELD, holdFiles, MARKER } from "./file-hold.ts";
import { mediaJob, prepareJobs, startJobs, stopJobs } from "./jobs.ts";
import { migrate } from "./migrate.ts";
import { folderStore, isMissing as gone, type Store } from "./object-store.ts";
import { HELD_FILES } from "./settings.ts";

const MARK = Buffer.from("NKB1");
/** The note of the file move, which belongs to one server and is not a file of the site. */
const MOVED = ".moved";
const PADDING = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" } as const;
const WRAPPED = 512;
const HEAD = MARK.length + WRAPPED + 12;
const TAG = 16;
const DAY = 86_400_000;
/** Connections that copy tables at the same time. */
const SIDE = 4;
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

/** The check comes last, so the target gets its name only when it has passed. */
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
  const part = `${target}.part`;
  try {
    await pipeline(body, decipher, createWriteStream(part, { flush: true }));
  } catch (error) {
    await rm(part, { force: true });
    throw new Error(`${name} is damaged`, { cause: error });
  }
  await rename(part, target);
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** Finished backups only, oldest first. */
export async function listBackups(dir: string): Promise<string[]> {
  const names = (await readdir(join(dir, "runs")).catch((): string[] => [])).sort();
  const done = await Promise.all(names.map((name) => exists(join(dir, "runs", name, "manifest"))));
  return names.filter((_, index) => done[index]);
}

/**
 * The owner sees every row. Should a row rule ever apply to it, the query fails: a copy that silently
 * lacks rows is worse than none.
 */
async function asOwner(ownerUrl: string) {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  await client.query("set row_security = off");
  return client;
}

/** One backup or restore at a time. The lock ends with the connection, however that ends. */
async function alone(client: pg.Client, busy: string) {
  const { rows } = await client.query("select pg_try_advisory_lock(492003) as free");
  if (!rows[0].free) throw new Error(busy);
}

interface Table {
  name: string;
  columns: string[];
}

/** Several connections copy the tables, and all of them see the database as the first one does. */
async function copyTables(
  ownerUrl: string,
  snapshot: string,
  tables: Table[],
  run: string,
  id: string,
  key: KeyObject,
) {
  const waiting = [...tables];
  const done: Manifest["tables"] = [];
  const copy = async () => {
    const client = await asOwner(ownerUrl);
    try {
      await client.query("begin isolation level repeatable read read only");
      await client.query(`set transaction snapshot ${client.escapeLiteral(snapshot)}`);
      for (let table = waiting.shift(); table; table = waiting.shift()) {
        const { name, columns } = table;
        const rows = client.query(
          // A table in parts can only be copied through a query.
          copyTo(`copy (select ${columns.map(quote).join(", ")} from ${quote(name)}) to stdout`),
        );
        await lockTo(join(run, name), `${id}/${name}`, key, rows, createGzip());
        done.push({ name, columns, rows: rows.rowCount });
      }
    } finally {
      await client.end();
    }
  };
  const failed = (await Promise.allSettled(Array.from({ length: SIDE }, copy))).find(
    (end) => end.status === "rejected",
  );
  if (failed) throw failed.reason;
  return done.sort((a, b) => a.name.localeCompare(b.name));
}

/** Every file the database names. Each may lie in one of the listed places. */
async function namedFiles(client: pg.Client): Promise<string[][]> {
  const { rows } = await client.query<{ places: string[] }>(
    `select array[storage_key] as places from document where state = 'ready' and storage_key is not null
     union all
     select array['public/' || file, 'hidden/' || file, 'held/' || file] from (
       select distinct m.id || '/' || regexp_replace(u.url, '^.*/', '') as file
       from media m, lateral (
         select v ->> 'url' as url from jsonb_array_elements(m.variants) v union all select m.public_key) u
       where u.url like '%/' || m.id || '/%' and (m.state = 'ready' or (m.state = 'checking' and m.screening is not null)
         or (m.hidden_until is not null and m.rejected_reason = 'hidden_by_staff') or m.rejected_reason = any($1))
     ) named
     union all select array[storage_key] from capture_file
     union all select array[storage_key] from recording where storage_key is not null
     union all select array[file_key] from data_request where file_key is not null
     union all select array[archive_key] from listing_import where archive_key is not null and archive_ready`,
    [HELD_FILES],
  );
  return rows.map((row) => row.places);
}

type Stored = Map<string, Manifest["files"][number]>;

/** Adds every file not yet seen, also those set aside during this backup, under the name it had. */
async function copyFiles(sources: Store[], dir: string, key: KeyObject, stored: Stored) {
  for (const source of sources) {
    for await (const { key: path, size, at } of source.list()) {
      const parts = path.split("/");
      const name = (parts[0] === HELD ? parts.slice(2) : parts).join("/");
      // An upload can still grow while it is copied, and its owner can send it again.
      if (name === MARKER || name === MOVED || name.startsWith("incoming/") || stored.has(name)) continue;
      // Files never change after they are written, so the same path, size and time is the same file.
      const object = createHash("sha256").update(`${name}|${size}|${at.getTime()}`).digest("hex");
      const target = join(dir, "objects", object);
      try {
        if (!(await exists(target))) await lockTo(target, object, key, await source.open(path));
        // What was copied, which is not always what the list said. The cipher keeps the length.
        stored.set(name, { path: name, object, size: (await stat(target)).size - HEAD - TAG });
      } catch (error) {
        // Moved while it was read. The next look finds it in its new place.
        if (!gone(error)) throw error;
        await rm(`${target}.part`, { force: true });
      }
    }
  }
}

const notIn = (stored: Stored) => (places: string[]) => !places.some((place) => stored.has(place));

/** Copies the files and says which of those the database names are not there. */
async function collect(client: pg.Client, named: string[][], sources: Store[], dir: string, key: KeyObject) {
  const stored: Stored = new Map();
  await copyFiles(sources, dir, key, stored);
  // A file that moved behind the first look is found by the second.
  await copyFiles(sources, dir, key, stored);
  let missing = named.filter(notIn(stored));
  if (missing.length) {
    // Not a fault if it was already being removed when the backup began.
    const still = new Set((await namedFiles(client)).map((places) => places[0]));
    missing = missing.filter((places) => still.has(places[0]));
  }
  return { files: [...stored.values()], missing: missing.map((places) => places[0]!) };
}

async function sizeOf(paths: string[]) {
  let bytes = 0;
  for (const path of paths) bytes += (await stat(path)).size;
  return bytes;
}

export async function backup(options: {
  ownerUrl: string;
  dir: string;
  publicKey: string;
  filesDir: string;
  /** The shared store, when the site uses one. Its files are copied one by one, then what is still in the folder. */
  store?: Store | null;
  days: number;
  /** For tests: between reading the database and copying the files. */
  beforeFiles?: () => Promise<void>;
}) {
  const key = publicKey(options.publicKey);
  const started = new Date();
  const id = started.toISOString().replace(/[:.]/g, "-");
  const run = join(options.dir, "runs", id);
  const root = resolve(options.filesDir);

  const client = await asOwner(options.ownerUrl);
  try {
    await alone(client, "A backup is already running");
    try {
      await mkdir(join(options.dir, "objects"), { recursive: true });
      await mkdir(run, { recursive: true });
      const release = await holdFiles(root);
      let releaseStore: (() => Promise<void>) | undefined;
      let manifest: Manifest;
      let missing: string[];
      try {
        releaseStore = await options.store?.hold();
        await client.query("begin isolation level repeatable read read only");
        const { rows: shared } = await client.query("select pg_export_snapshot() as id");
        const { rows: migrations } = await client.query("select name, checksum from schema_migration order by name");
        const { rows: columns } = await client.query<Table>(`
          select c.relname as name, array_agg(a.attname::text order by a.attnum) as columns
          from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
          where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> 'schema_migration'
          group by c.relname order by c.relname`);
        const named = await namedFiles(client);
        const tables = await copyTables(options.ownerUrl, shared[0].id, columns, run, id, key);
        const { rows: sequences } = await client.query(
          "select sequencename as name, last_value::text as value from pg_sequences where schemaname = 'public' and last_value is not null",
        );
        // The database is let go before the files, which take the longest.
        await client.query("commit");
        await options.beforeFiles?.();
        const sources = [...(options.store ? [options.store] : []), folderStore(root)];
        const found = await collect(client, named, sources, options.dir, key);
        manifest = { id, migrations, tables, sequences, files: found.files };
        missing = found.missing;
      } finally {
        await release();
        await releaseStore?.();
      }
      // Readable without the private key, so old files can be cleaned. The names say nothing.
      await writeFile(join(run, "objects"), manifest.files.map((file) => file.object).join("\n"), { flush: true });
      await lockTo(
        join(run, "manifest"),
        `${id}/manifest`,
        key,
        Readable.from([JSON.stringify(manifest)]),
        createGzip(),
      );

      const bytes = await sizeOf([
        ...["objects", "manifest", ...manifest.tables.map((table) => table.name)].map((name) => join(run, name)),
        ...manifest.files.map((file) => join(options.dir, "objects", file.object)),
      ]);
      const removed = await prune(options.dir, options.days);
      const counts = { tables: manifest.tables.length, files: manifest.files.length };
      const details = {
        id,
        result: missing.length ? "files missing" : "ok",
        ...counts,
        missing: missing.length,
        bytes,
        seconds: Math.round((Date.now() - started.getTime()) / 1000),
      };
      await client.query(
        `insert into system_run (name, ran_at, started_at, finished_at, details) values ('backup', now(), $1, now(), $2)
         on conflict (name) do update set ran_at = now(), started_at = excluded.started_at, finished_at = now(),
           error = null, details = excluded.details`,
        [started, JSON.stringify(details)],
      );
      for (const name of missing) console.error(`Named in the database but not stored: ${name}`);
      return { id, ...counts, missing, bytes, removed, rights: await missingRights(client) };
    } catch (error) {
      // The time of the last good backup stays, so the warning about its age still comes.
      await client
        .query("rollback")
        .then(() =>
          client.query(
            `update system_run set started_at = $1, finished_at = now(), error = $2,
               details = details || '{"result": "failed"}' where name = 'backup'`,
            [started, (error as Error).message.slice(0, 500)],
          ),
        )
        .catch(console.error);
      throw error;
    }
  } finally {
    await client.end();
  }
}

/** Commands for the administrator of the database. Nothing else shows that they are missing before the day they are needed. */
export async function missingRights(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ command: string }>(`
    select format('grant set on parameter session_replication_role to %I', current_user) as command
      where not has_parameter_privilege('session_replication_role', 'set')
    union all select format('grant pg_read_all_stats to %I', current_user)
      where not pg_has_role('pg_read_all_stats', 'usage')`);
  return rows.map((row) => row.command);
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

async function readManifest(run: string, id: string, key: KeyObject, work: string) {
  const list = join(work, "manifest");
  if (!(await exists(list))) await openFrom(join(run, "manifest"), `${id}/manifest`, key, list);
  const chunks: Buffer[] = [];
  for await (const chunk of createReadStream(list).pipe(createGunzip())) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Manifest;
}

/** Everything is opened and checked before the first row is written. What passed once is not opened again. */
async function openAll(dir: string, manifest: Manifest, key: KeyObject, work: string) {
  const { id } = manifest;
  for (const { name } of manifest.tables) {
    const target = join(work, "tables", name);
    if (!(await exists(target))) await openFrom(join(dir, "runs", id, name), `${id}/${name}`, key, target);
  }
  // Already in its final place if an earlier try got that far.
  if (await exists(join(work, "placed"))) return;
  for (const file of manifest.files) {
    const target = resolve(work, "files", file.path);
    if (!target.startsWith(resolve(work, "files") + sep)) throw new Error(`${file.path} leaves the files folder`);
    if (await exists(target)) continue;
    await openFrom(join(dir, "objects", file.object), file.object, key, target);
    if ((await stat(target)).size !== file.size) {
      await rm(target);
      throw new Error(`${file.path} is damaged`);
    }
  }
}

/**
 * People who deleted their account after this backup stay deleted. Here they lose their sign-in and offers.
 * The worker then ends the account the usual way, with its files and words.
 */
async function deleteAgain(client: pg.Client, dir: string): Promise<number> {
  const listed = (await readdir(join(dir, "deleted")).catch(() => [])).filter((name) => UUID.test(name));
  // An account needs a number or an address until it has ended, so it gets one that nobody has.
  const { rowCount } = await client.query(
    `with gone as (
       update account set delete_after = now(), display_name = 'Deleted user',
         phone_hash = case when phone_hash is not null then sha256(convert_to(gen_random_uuid()::text, 'UTF8')) end,
         email_hash = case when email_hash is not null then sha256(convert_to(gen_random_uuid()::text, 'UTF8')) end
       where id = any($1::uuid[]) and status <> 'deleted' returning id
     ), closed as (
       update offer set status = 'closed', closed_reason = 'account deleted', updated_at = now()
       where seller_id in (select id from gone) and status in ('draft', 'checking', 'live', 'paused')
     ), ended as (
       update session set revoked_at = now() where account_id in (select id from gone) and revoked_at is null
     )
     select id from gone`,
    [listed],
  );
  return rowCount ?? 0;
}

/** Jobs are not in a backup. File checks that were not finished start again. */
async function startChecks(ownerUrl: string, client: pg.Client) {
  const boss = await startJobs(ownerUrl);
  try {
    const { rows: media } = await client.query("select id, kind from media where state = 'checking'");
    const { rows: papers } = await client.query("select id from document where state = 'checking'");
    for (const row of media) await boss.send(mediaJob(row.kind), { mediaId: row.id });
    for (const row of papers) await boss.send("document.process", { documentId: row.id });
  } finally {
    await stopJobs();
  }
}

/**
 * Fills a new, empty database. Each finished step is noted in it, so after a stop the same command
 * goes on where it was. The note goes away with the last step.
 */
export async function restore(options: {
  ownerUrl: string;
  dir: string;
  privateKey: string;
  filesDir: string;
  /** Where the files go when the site uses the shared store. It must be empty at the start. */
  store?: Store | null;
  id?: string;
  /** For tests: called after each noted step. */
  after?: (step: string) => void;
}) {
  const key = privateKey(options.privateKey);
  const files = resolve(options.filesDir);
  const client = await asOwner(options.ownerUrl);
  try {
    await alone(client, "A restore is already running");
    const { rows: state } = await client.query(
      `select to_regclass('restore.step') is not null as begun, to_regclass('public.account') is not null as used,
         (select oid::text from pg_database where datname = current_database()) as database`,
    );
    const { begun, used, database } = state[0];
    const done = new Map<string, { id?: string; count?: number }>();
    if (begun) {
      const { rows } = await client.query("select name, details from restore.step");
      for (const row of rows) done.set(row.name, row.details);
    } else {
      if (used) throw new Error("The database is not empty");
      if ((await readdir(files).catch(() => [])).length) throw new Error("The files folder is not empty");
      if (options.store && !(await options.store.list().next()).done) throw new Error("The file store is not empty");
    }
    const noted = done.get("begun")?.id;
    if (noted && options.id && options.id !== noted) {
      throw new Error(`This database holds an unfinished restore of ${noted}. Finish it, or use a new one`);
    }
    const id = noted ?? options.id ?? (await listBackups(options.dir)).at(-1);
    if (!id) throw new Error("There is no finished backup in this folder");

    const work = join(dirname(files), `.restore-${database}-${id}`);
    let manifest: Manifest;
    try {
      manifest = await readManifest(join(options.dir, "runs", id), id, key, work);
      await openAll(options.dir, manifest, key, work);
    } catch (error) {
      // Nothing was written yet, so no opened data stays behind.
      if (!begun) await rm(work, { recursive: true, force: true });
      throw error;
    }

    const step = async (name: string, run: () => Promise<object | undefined>) => {
      if (done.has(name)) return;
      await client.query("begin");
      try {
        const details = (await run()) ?? {};
        await client.query("insert into restore.step (name, details) values ($1, $2)", [name, details]);
        await client.query("commit");
        done.set(name, details);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
      options.after?.(name);
    };

    if (!begun) {
      await client.query(
        "begin; create schema restore; create table restore.step (name text primary key, details jsonb not null)",
      );
      await client.query("insert into restore.step (name, details) values ('begun', $1)", [{ id }]);
      await client.query("commit");
      done.set("begun", { id });
      options.after?.("begun");
    }
    await step("schema", async () => {
      await migrate(options.ownerUrl, manifest.migrations.at(-1)!.name);
      const { rows: applied } = await client.query("select name, checksum from schema_migration order by name");
      if (JSON.stringify(applied) !== JSON.stringify(manifest.migrations)) {
        throw new Error("The backup was made with other migrations than this version has");
      }
      return undefined;
    });
    // Migrations add rows of their own.
    await step("emptied", async () => {
      await client.query(`truncate ${manifest.tables.map((table) => quote(table.name)).join(", ")}`);
      return undefined;
    });
    for (const table of manifest.tables) {
      await step(`table ${table.name}`, async () => {
        // Rules that write history or refuse old rows must not run again on rows that already passed them.
        await client.query("set local session_replication_role = replica");
        const into = client.query(
          copyFrom(`copy ${quote(table.name)} (${table.columns.map(quote).join(", ")}) from stdin`),
        );
        await pipeline(createReadStream(join(work, "tables", table.name)), createGunzip(), into);
        if (into.rowCount !== table.rows) {
          throw new Error(`${table.name} has ${into.rowCount} rows instead of ${table.rows}`);
        }
        return undefined;
      });
    }
    await step("sequences", async () => {
      for (const { name, value } of manifest.sequences) {
        await client.query("select setval(quote_ident($1)::regclass, $2::bigint)", [name, value]);
      }
      return undefined;
    });
    await step("migrations", async () => {
      await migrate(options.ownerUrl);
      await prepareJobs(options.ownerUrl);
      return undefined;
    });
    await step("files", async () => {
      const opened = join(work, "files");
      const placed = join(work, "placed");
      // With this note, a folder that is not there any more was moved.
      if (!(await exists(placed))) {
        await mkdir(opened, { recursive: true });
        await writeFile(placed, "");
      }
      if (options.store && (await exists(opened))) {
        for await (const file of folderStore(opened).list()) {
          await options.store.put(file.key, { path: join(opened, file.key) });
        }
        await rm(opened, { recursive: true, force: true });
      } else if (await exists(opened)) {
        await rm(files, { recursive: true, force: true });
        await rename(opened, files);
      }
      return undefined;
    });
    // Uploads are not in a backup, so those that were on their way start at the beginning.
    await step("uploads", async () => {
      for (const table of ["media", "document"]) {
        await client.query(`update ${table} set uploaded_bytes = 0 where state = 'uploading'`);
      }
      return undefined;
    });
    await step("jobs", async () => {
      await startChecks(options.ownerUrl, client);
      return undefined;
    });
    await step("deletions", async () => ({ count: await deleteAgain(client, options.dir) }));
    // Without it the first minutes run with bad plans.
    await step("analyze", async () => {
      await client.query("analyze");
      return undefined;
    });

    const stored = new Set(manifest.files.map((file) => file.path));
    const missing = (await namedFiles(client)).filter((places) => !places.some((place) => stored.has(place)));
    for (const places of missing) console.error(`Named in the database but not in the backup: ${places[0]}`);
    await client.query("drop schema restore cascade");
    await rm(work, { recursive: true, force: true });
    return {
      id,
      tables: manifest.tables.length,
      files: manifest.files.length,
      missing: missing.length,
      deletedAgain: done.get("deletions")!.count!,
    };
  } finally {
    await client.end();
  }
}

/**
 * For a database brought back to a chosen minute from its log, before the programs start: deletes again
 * whoever left after that minute, and says how far it reaches and which files it names that are not there.
 */
export async function recovered(options: { ownerUrl: string; dir: string; filesDir: string; store?: Store | null }) {
  // Without the list of deletions, people who left would quietly come back.
  if (!(await exists(join(options.dir, "runs")))) throw new Error(`${options.dir} is not a backup folder`);
  const client = await asOwner(options.ownerUrl);
  try {
    await alone(client, "A backup or restore is running");
    const { rows } = await client.query<{ recovering: boolean; replayed: Date | null; recorded: Date | null }>(
      `select pg_is_in_recovery() as recovering, pg_last_xact_replay_timestamp() as replayed,
         (select max(recorded_at) from audit_event) as recorded`,
    );
    const { recovering, replayed, recorded } = rows[0]!;
    if (recovering) throw new Error("The database is still recovering. Wait until it accepts changes");
    await client.query("begin");
    const deletedAgain = await deleteAgain(client, options.dir);
    await client.query("commit");

    const stored = new Set<string>();
    const sources = [...(options.store ? [options.store] : []), folderStore(options.filesDir)];
    for (const source of sources) for await (const { key } of source.list()) stored.add(key);
    const missing = (await namedFiles(client))
      .filter((places) => !places.some((place) => stored.has(place)))
      .map((places) => places[0]!);
    return { replayed, recorded, deletedAgain, missing };
  } finally {
    await client.end();
  }
}
