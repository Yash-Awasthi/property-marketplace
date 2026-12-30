import { type Db, sql, type Trx } from "../db.ts";
import { HELD, MARKER } from "../file-hold.ts";
import { MOVED, stores } from "../files.ts";
import { enqueue, mediaJob, sendLater } from "../jobs.ts";
import { notify } from "../notify.ts";
import type { Entry, Store } from "../object-store.ts";
import { AWAY_FAULTS, afterRefusal } from "../processing.ts";
import { HELD_FILES } from "../settings.ts";
import { addressOfFile } from "../take-down.ts";
import { BATCH } from "./shared.ts";

/** After so many failed jobs a file that is missing or cannot be read is given up. */
const ROUNDS = 3;

async function giveUp(trx: Trx, table: "media" | "document", id: string): Promise<void> {
  const set = { state: "rejected", rejectedReason: "unreadable" } as const;
  if (table === "media") {
    const item = await trx
      .updateTable("media")
      .set(set)
      .where("id", "=", id)
      .where("state", "=", "checking")
      .returning(["id", "offerId", "addedBy"])
      .executeTakeFirst();
    if (item) await afterRefusal(trx, item, set.rejectedReason);
    return;
  }
  const item = await trx
    .updateTable("document")
    .set(set)
    .where("id", "=", id)
    .where("state", "=", "checking")
    .returning("accountId")
    .executeTakeFirst();
  if (!item) return;
  const reason = set.rejectedReason;
  await notify(trx, item.accountId, "offers", "file_refused", `document:${id}`, { reason });
}

/** A file whose check kept failing, for example while the scanner was away, is tried again. One that waits for a person is not. */
export async function checkFilesAgain(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    for (const [table, key] of [
      ["media", "mediaId"],
      ["document", "documentId"],
    ] as const) {
      const { rows } = await sql<{ id: string; kind: string; failed: number }>`
        select f.id, f.kind, (select count(*)::int from pgboss.job j where j.name like '%.process' and j.state = 'failed'
            and j.data ->> ${key} = f.id::text and coalesce(j.output ->> 'message', '') <> all(${AWAY_FAULTS}::text[])) as failed
        from ${sql.table(table)} f
        where f.state = 'checking' and to_jsonb(f) ->> 'screening' is null and f.created_at < now() - interval '30 minutes'
          and not exists (select 1 from pgboss.job j where j.name like '%.process' and j.state in ('created', 'retry', 'active') and j.data ->> ${key} = f.id::text)
        order by f.created_at limit ${BATCH}`.execute(trx);
      for (const { id, kind, failed } of rows) {
        if (failed >= ROUNDS) await giveUp(trx, table, id);
        else if (table === "media") await enqueue(trx, mediaJob(kind), { mediaId: id });
        else await enqueue(trx, "document.process", { documentId: id });
      }
    }
  });
}

const DAY = 86_400_000;
/** More than this many and more than this share of all files is a mistake somewhere, not litter. */
const MOST = { count: 100, share: 0.05 };
const FOLDERS = ["public", "hidden", "held", "leaving", "incoming", "private"];
/** Where the files of a picture lie, each in a folder with the picture's id. */
const OF_MEDIA = new Set(["public", "hidden", "held", "leaving"]);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Files and uploads of every account: the worker only, whose view no row rule narrows. */
async function namedKeysOfAll(db: Db, keys: string[]): Promise<Set<string>> {
  const ids = (folders: Set<string>) =>
    keys.flatMap((key) => {
      const [folder = "", id = ""] = key.split("/");
      return folders.has(folder) && UUID.test(id) ? [id] : [];
    });
  const ofMedia = ids(OF_MEDIA);
  const incoming = ids(new Set(["incoming"]));
  const { rows: stored } = await sql<{ name: string }>`
    select storage_key as name from document where storage_key = any(${keys}::text[])
    union all select storage_key from recording where storage_key = any(${keys}::text[])
    union all select file_key from data_request where file_key = any(${keys}::text[])
    union all select archive_key from listing_import where archive_key = any(${keys}::text[])`.execute(db);
  // A refused or removed picture keeps its files only while something still needs them.
  const { rows: pictures } = await sql<{ id: string }>`
    select m.id from media m join offer o on o.id = m.offer_id
    where m.id = any(${ofMedia}::uuid[]) and (m.state <> 'rejected' or m.hidden_until is not null
      or m.rejected_reason = any(${HELD_FILES}::text[]) or is_held(o.seller_id))`.execute(db);
  const { rows: adverts } = await sql<{ id: string }>`
    select video_id as id from campaign where video_id = any(${[...ofMedia, ...incoming]}::uuid[]) and video_state <> 'refused'
    union all select id::uuid from (select substring(picture from '/([0-9a-f-]{36})/[^/]+$') as id from campaign where picture is not null) p
      where id = any(${ofMedia}::text[])`.execute(db);
  const { rows: uploads } = await sql<{ id: string }>`
    select id from media where id = any(${incoming}::uuid[]) and state in ('uploading', 'checking')
    union all select id from document where id = any(${incoming}::uuid[]) and state in ('uploading', 'checking')`.execute(
    db,
  );
  const media = new Set([...pictures, ...adverts].map((row) => row.id));
  const waiting = new Set([...uploads, ...adverts].map((row) => row.id));
  const named = new Set(stored.map((row) => row.name));
  for (const key of keys) {
    const [folder = "", id = ""] = key.split("/");
    if ((OF_MEDIA.has(folder) && media.has(id)) || (folder === "incoming" && waiting.has(id))) named.add(key);
  }
  return named;
}

interface Found extends Entry {
  store: Store;
}

async function look(db: Db) {
  const old = Date.now() - DAY;
  const all: Found[] = [];
  const aside: Found[] = [];
  let files = 0;
  for (const store of stores.remote ? [stores.remote, stores.local] : [stores.local]) {
    for await (const entry of store.list()) {
      const folder = entry.key.split("/")[0]!;
      if (folder === HELD) aside.push({ ...entry, store });
      if (entry.key === MARKER || entry.key === MOVED || !FOLDERS.includes(folder)) continue;
      files++;
      if (entry.at.getTime() < old) all.push({ ...entry, store });
    }
  }
  const unnamed: Found[] = [];
  for (let from = 0; from < all.length; from += BATCH) {
    const group = all.slice(from, from + BATCH);
    const named = await namedKeysOfAll(
      db,
      group.map((found) => found.key),
    );
    unnamed.push(...group.filter((found) => !named.has(found.key)));
  }
  return { files, unnamed, aside: aside.filter((found) => found.at.getTime() < old) };
}

/** Uploads to the store that were never finished and that no row waits for. */
async function endUploads(db: Db): Promise<void> {
  if (!stores.remote) return;
  for await (const upload of stores.remote.unfinished()) {
    if (upload.at.getTime() >= Date.now() - DAY) continue;
    if (!(await namedKeysOfAll(db, [upload.key])).size) await upload.abort();
  }
}

const note = (db: Db, details: object) =>
  sql`insert into system_run (name, details) values ('file-sweep', ${JSON.stringify(details)}::jsonb)
    on conflict (name) do update set details = system_run.details || excluded.details`.execute(db);

/** Removes stored files that no row names and that are older than a day. */
export async function sweepFiles(db: Db): Promise<void> {
  // A backup counts on every file it saw, so nothing is judged while one runs.
  const busy = async () => (await stores.local.busy()) || !!(await stores.remote?.busy());
  if (await busy()) return;
  const { files, unnamed, aside } = await look(db);
  const stopped = unnamed.length > MOST.count && unnamed.length > files * MOST.share;
  let removed = 0;
  if (!stopped) {
    const addresses: string[] = [];
    for (const { store, key } of unnamed) {
      if (key.startsWith("public/")) addresses.push(addressOfFile(key));
      await store.remove(key);
      removed++;
    }
    if (addresses.length) await sendLater("edge.purge", { addresses });
    // What a stopped backup had set aside.
    if (!(await busy())) for (const { store, key } of aside) await store.remove(key);
    await endUploads(db);
  }
  await note(db, { files, unnamed: unnamed.length, removed, stopped });
  if (stopped) throw new Error(`${unnamed.length} of ${files} stored files have no row. Nothing was removed`);
}
