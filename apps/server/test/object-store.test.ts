import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buffer } from "node:stream/consumers";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { asSystem } from "../src/acting.ts";
import { backup, makeBackupKeys, restore } from "../src/backup.ts";
import { sweepFiles } from "../src/clock/files.ts";
import { encryptFile } from "../src/crypto.ts";
import { asAccount, connect, type Db } from "../src/db.ts";
import { env, problemsIn, readSettings } from "../src/env.ts";
import { load, MOVED, openSealed, stores } from "../src/files.ts";
import { moveFiles } from "../src/move-files.ts";
import { folderStore, PART, type SharedStore, STORE_DOWN, type Store, s3Store } from "../src/object-store.ts";
import { processDocument, processMedia } from "../src/processing.ts";
import { edge, hideMedia, settleFiles } from "../src/take-down.ts";
import { fakeStore } from "./fake-store.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker, PDF, picture } from "./make.ts";
import { DATABASE, PORT } from "./setup.ts";

const DAY = 86_400_000;
const PUBLIC = "https://files.example.in";
let t: Test;
let worker: Db;
let make: ReturnType<typeof maker>;
let fake: Awaited<ReturnType<typeof fakeStore>>;
let remote: SharedStore;
let folder: string;
const local = stores.local;

beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  worker = connect(env.WORKER_DATABASE_URL, 4);
  fake = await fakeStore();
  remote = s3Store(fake.settings);
  folder = await mkdtemp(join(tmpdir(), "marketplace-store-"));
  env.STORE_PUBLIC_URL = PUBLIC;
});
beforeEach(() => {
  stores.remote = null;
  stores.local = local;
  fake.state.down = false;
  fake.state.pageSize = 1000;
  fake.open.clear();
  fake.closed.clear();
  fake.uploads.clear();
});
afterAll(async () => {
  stores.remote = null;
  stores.local = local;
  await worker.destroy();
  await make.stop();
  await t.stop();
  await fake.stop();
  await rm(folder, { recursive: true, force: true });
});

const text = async (store: Store, key: string, from?: number, to?: number) =>
  String(await buffer(await store.open(key, from, to)));
const keys = async (store: Store, prefix?: string) => {
  const found: string[] = [];
  for await (const { key } of store.list(prefix)) found.push(key);
  return found.sort();
};
const there = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

describe.each(["folder", "store"] as const)("the %s form", (form) => {
  let store: Store;
  let at = 0;
  beforeEach(() => {
    store = form === "folder" ? folderStore(join(folder, `same-${at++}`)) : remote;
  });

  test("keeps, reads, moves and removes files", async () => {
    await store.put("private/one", Buffer.from("0123456789"));
    await store.put("public/a/480.webp", Buffer.from("small"));
    await store.put("public/a/960.webp", Buffer.from("large"));
    await store.put("public/ab/480.webp", Buffer.from("other"));
    expect(await text(store, "private/one")).toBe("0123456789");
    expect(await text(store, "private/one", 2, 4)).toBe("234");
    expect(await text(store, "private/one", 8)).toBe("89");
    expect(await store.size("private/one")).toBe(10);

    await store.move("public/a", "hidden/a");
    expect(await keys(store)).toEqual(["hidden/a/480.webp", "hidden/a/960.webp", "private/one", "public/ab/480.webp"]);
    await store.move("hidden/a", "public/a");
    await store.move("public/nothing", "hidden/nothing");
    await store.remove("public/a");
    await store.remove("public/a");
    expect(await keys(store)).toEqual(["private/one", "public/ab/480.webp"]);
    await expect(store.open("public/a/480.webp")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(store.size("public/a/480.webp")).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("sets a removed file aside while a backup runs", async () => {
    await store.put("public/b/1.webp", Buffer.from("kept for the backup"));
    const release = await store.hold();
    expect(await store.busy()).toBe(true);
    await store.remove("public/b");
    const aside = (await keys(store)).filter((key) => key.startsWith(".removed/"));
    expect(aside).toEqual([expect.stringMatching(/^\.removed\/[^/]+\/public\/b\/1\.webp$/)]);
    expect(await text(store, aside[0]!)).toBe("kept for the backup");
    await release();
    expect(await store.busy()).toBe(false);
    expect(await keys(store)).toEqual([]);
  });
});

test("a list longer than one page of the store is read to its end", async () => {
  fake.state.pageSize = 2;
  for (const name of ["a", "b", "c", "d", "e"]) await remote.put(`private/${name}`, Buffer.from(name));
  expect(await keys(remote)).toHaveLength(5);

  for (const name of ["a", "b", "c", "d", "e"]) await remote.partAddress(`incoming/${name}`, 0, 10);
  const left: string[] = [];
  for await (const upload of remote.unfinished()) {
    left.push(upload.key);
    // As the clean-up does, while the list is still read.
    await upload.abort();
  }
  expect(left).toEqual(["a", "b", "c", "d", "e"].map((name) => `incoming/${name}`));
  expect(fake.uploads.size).toBe(0);
});

test("a signed address takes one part of the exact size for a short time", async () => {
  const total = PART + 100;
  const data = Buffer.alloc(total, 7);
  for (let offset = 0; offset < total; offset = await remote.sent("incoming/two", total)) {
    const { url, length } = await remote.partAddress("incoming/two", offset, total);
    const query = new URL(url).searchParams;
    expect(query.get("X-Amz-Expires")).toBe("900");
    expect(query.get("X-Amz-SignedHeaders")).toContain("content-length");
    expect(new URL(url).pathname).toBe("/site-private/incoming/two");
    expect(length).toBe(Math.min(PART, total - offset));
    expect(await remote.finish("incoming/two", total)).toBe(false);
    await fetch(url, { method: "PUT", body: data.subarray(offset, offset + length) });
  }
  expect(await remote.finish("incoming/two", total)).toBe(true);
  expect(await remote.finish("incoming/two", total)).toBe(true);
  expect(await remote.sent("incoming/two", total)).toBe(total);
  expect(fake.closed.get("incoming/two")!.body.equals(data)).toBe(true);
});

test("production does not start without all of the store settings", () => {
  const set = readSettings({ NODE_ENV: "test" });
  const complaints = (more: object) => problemsIn({ ...set, ...more }).filter((line) => /STORE_|EDGE_/.test(line));
  const all = {
    STORE_ENDPOINT: "https://store.example.in",
    STORE_PUBLIC_BUCKET: "open",
    STORE_PUBLIC_KEY_ID: "1",
    STORE_PUBLIC_SECRET: "a",
    STORE_PRIVATE_BUCKET: "closed",
    STORE_PRIVATE_KEY_ID: "2",
    STORE_PRIVATE_SECRET: "b",
    STORE_PUBLIC_URL: PUBLIC,
  };
  const edge = { EDGE_PURGE_URL: "https://edge.example.in", EDGE_PURGE_SECRET: "e".repeat(24) };
  expect(complaints({ ...all, ...edge })).toEqual([]);
  expect(complaints({ ...all, ...edge, STORE_PRIVATE_SECRET: undefined })).toEqual([
    "STORE_PRIVATE_SECRET: all STORE_ settings",
  ]);
  expect(complaints({ ...all, ...edge, STORE_PRIVATE_BUCKET: "open" })).toHaveLength(1);
  expect(complaints({ ...all, ...edge, STORE_PRIVATE_KEY_ID: "1" })).toHaveLength(1);
  expect(complaints({ ...all, EDGE_PURGE_URL: "https://edge.example.in" })).toHaveLength(1);
});

async function seller(name: string) {
  const who = await t.signIn(name);
  const offer = await who.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
  });
  return { who, offerId: offer.body.id as string };
}

/** The way the page does it: to the address the server names, then a word to the server. */
async function send(who: Client, path: string, data: Buffer) {
  const first = (await who.get(path)).body;
  expect(first).toMatchObject({ offset: 0, direct: { length: data.length } });
  const early = await who.patch(path, {}, { "upload-offset": "0" });
  expect(early.body.code).toBe("TRY_LATER");
  await fetch(first.direct.url, { method: "PUT", body: data });
  expect((await who.patch(path, {}, { "upload-offset": "0" })).body).toEqual({ offset: data.length });
  expect((await who.post(`${path}/complete`)).status).toBe(202);
}

async function storedPhoto(who: Client, offerId: string): Promise<string> {
  const data = await picture();
  const made = await who.post(`/offers/${offerId}/media`, { kind: "photo", bytes: data.length });
  await send(who, `/uploads/media/${made.body.id}`, data);
  await processMedia(worker, made.body.id);
  return made.body.id;
}

const media = async (id: string) =>
  (await t.owner.query("select state, rejected_reason, variants from media where id = $1", [id])).rows[0];

test("an upload goes to the store, and a store that is down loses and refuses nothing", async () => {
  stores.remote = remote;
  const { who, offerId } = await seller("Store seller");
  const data = await picture();
  const made = await who.post(`/offers/${offerId}/media`, { kind: "photo", bytes: data.length });
  await send(who, `/uploads/media/${made.body.id}`, data);

  fake.state.down = true;
  for (let run = 0; run < 7; run++) await expect(processMedia(worker, made.body.id)).rejects.toThrow(STORE_DOWN);
  expect(await media(made.body.id)).toMatchObject({ state: "checking", rejected_reason: null });
  fake.state.down = false;

  await processMedia(worker, made.body.id);
  const row = await media(made.body.id);
  expect(row.state).toBe("ready");
  expect(row.variants[0].url).toBe(`${PUBLIC}/public/${made.body.id}/480.webp`);
  expect(fake.open.has(`public/${made.body.id}/480.webp`)).toBe(true);
  expect(fake.closed.has(`incoming/${made.body.id}`)).toBe(false);
});

test("a paper is kept encrypted in the private bucket and opened only through the server", async () => {
  stores.remote = remote;
  const who = await t.signIn("Store paper");
  const made = await who.post("/documents", { kind: "title", bytes: PDF.length });
  await send(who, `/uploads/document/${made.body.id}`, PDF);
  await processDocument(worker, made.body.id);

  const stored = fake.closed.get(`private/${made.body.id}`)!.body;
  expect(stored.includes(Buffer.from("%PDF"))).toBe(false);
  expect([...fake.open.keys()]).toEqual([]);
  expect(String(await buffer(await openSealed(`private/${made.body.id}`)))).toBe(String(PDF));
  const link = await who.get(`/documents/${made.body.id}/link`);
  const file = await who.get(link.body.url.replace("/v1", ""));
  expect(file.status).toBe(200);
  expect(file.headers["cache-control"]).toBe("private, no-store");
});

test("a removal while the store is down is finished later, and the edge is asked until it answers", async () => {
  const calls: { key?: string; files: string[] }[] = [];
  let status = 500;
  const server = createServer(async (request, response) => {
    calls.push({ key: request.headers.authorization, ...JSON.parse(String(await buffer(request))) });
    response.writeHead(status).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  env.EDGE_PURGE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/purge`;
  env.EDGE_PURGE_SECRET = "s".repeat(24);
  const queued = async (name: string) =>
    (await t.owner.query("select data from pgboss.job where name = $1 order by created_on desc", [name])).rows;
  try {
    stores.remote = remote;
    const { who, offerId } = await seller("Edge seller");
    const id = await storedPhoto(who, offerId);

    fake.state.down = true;
    const after = await asAccount(t.db, who.id, (trx) =>
      asSystem(() => hideMedia(trx, id, { by: who.id, reason: "Shows a face" })),
    );
    await after();
    fake.state.down = false;
    expect(fake.open.has(`public/${id}/480.webp`)).toBe(true);
    expect(calls[0]).toMatchObject({ key: `Bearer ${"s".repeat(24)}` });
    expect(calls[0]!.files).toContain(`${PUBLIC}/public/${id}/480.webp`);
    expect((await queued("edge.purge"))[0]!.data.addresses).toContain(`${PUBLIC}/public/${id}/480.webp`);

    status = 200;
    await settleFiles(worker, (await queued("files.settle"))[0]!.data);
    expect(fake.open.has(`public/${id}/480.webp`)).toBe(false);
    expect(fake.closed.has(`hidden/${id}/480.webp`)).toBe(true);
    await edge.purge([`${PUBLIC}/public/${id}/480.webp`]);
    expect(await queued("edge.purge")).toHaveLength(1);
  } finally {
    env.EDGE_PURGE_URL = env.EDGE_PURGE_SECRET = undefined;
    server.close();
  }
});

async function put(root: string, key: string, data: string, age = 0) {
  const path = join(root, key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
  const at = new Date(Date.now() - age);
  await utimes(path, at, at);
}

test("files are copied once, compared, and go on after a stop", async () => {
  const root = join(folder, "move");
  await put(root, "private/deed", "the deed");
  await put(root, "public/a/480.webp", "picture");
  await put(root, "incoming/half", "half");
  await put(root, ".removed/x/public/b/1.webp", "gone");

  fake.state.down = true;
  expect(await moveFiles(null, root, remote)).toMatchObject({ files: 3, failed: 3, finished: false });
  expect(await there(join(root, MOVED))).toBe(false);
  fake.state.down = false;

  await remote.put("incoming/half", Buffer.from("newer"));
  expect(await moveFiles(null, root, remote)).toMatchObject({ copied: 2, differs: 1, failed: 0, finished: true });
  expect(await keys(remote)).toEqual(["incoming/half", "private/deed", "public/a/480.webp"]);
  expect(await text(remote, "incoming/half")).toBe("newer");
  expect(await readFile(join(root, "private/deed"), "utf8")).toBe("the deed");
  expect(await moveFiles(null, root, remote)).toMatchObject({ copied: 0, same: 2, finished: true });
});

test("a picture gets its new address only once the store has every size of it", async () => {
  const root = join(folder, "addresses");
  const seller = await t.signIn("Vera moves");
  const made = await seller.post("/offers", {
    publicPlace: "1",
    intent: "sale",
    sellerRole: "owner",
    property: await make.home(),
    terms: make.SALE,
  });
  const offerId = made.body.id;
  const add = async (...names: string[]) => {
    const id = crypto.randomUUID();
    const variants = names.map((name) => ({ width: 480, height: 360, url: `/v1/files/${id}/${name}` }));
    await t.owner.query(
      "insert into media (id, offer_id, kind, state, variants, public_key) values ($1, $2, 'video', 'ready', $3, $4)",
      [id, offerId, JSON.stringify(variants), `/v1/files/${id}/video.mp4`],
    );
    return id;
  };
  const [whole, half] = [await add("480.webp"), await add("480.webp", "960.webp")];
  await put(root, `public/${whole}/480.webp`, "small");
  await put(root, `public/${whole}/video.mp4`, "film");
  // Hidden for now. It moves too, or it would be lost when it is shown again.
  await put(root, `hidden/${half}/480.webp`, "small");
  await put(root, `hidden/${half}/video.mp4`, "film");
  stores.remote = remote;
  const owner = `postgres://owner:dev-only@localhost:${PORT}/${DATABASE}`;
  const addresses = async (id: string) =>
    (await t.owner.query("select variants, public_key from media where id = $1", [id])).rows[0]!;
  expect((await moveFiles(owner, root, remote)).addresses).toBe(1);
  expect(await addresses(whole)).toEqual({
    variants: [{ width: 480, height: 360, url: `${PUBLIC}/public/${whole}/480.webp` }],
    public_key: `${PUBLIC}/public/${whole}/video.mp4`,
  });
  expect((await addresses(half)).public_key).toBe(`/v1/files/${half}/video.mp4`);

  await put(root, `hidden/${half}/960.webp`, "large");
  expect((await moveFiles(owner, root, remote)).addresses).toBe(1);
  expect((await addresses(half)).variants.map(({ url }: { url: string }) => url)).toEqual([
    `${PUBLIC}/public/${half}/480.webp`,
    `${PUBLIC}/public/${half}/960.webp`,
  ]);
  expect((await moveFiles(owner, root, remote)).addresses).toBe(0);
});

test("what the store does not have yet is read from the folder", async () => {
  const root = join(folder, "both");
  stores.local = folderStore(root);
  stores.remote = remote;
  await put(root, "private/old", "from the folder");
  expect(String(await load("private/old"))).toBe("from the folder");
  await remote.put("private/old", encryptFile(Buffer.from("from the store")));
  expect(String(await buffer(await openSealed("private/old")))).toBe("from the store");
});

describe.each(["folder", "store"] as const)("the sweep in the %s form", (form) => {
  let root: string;
  const store = () => (form === "folder" ? stores.local : remote);
  const write = async (key: string, age: number) => {
    if (form === "folder") return put(root, key, "x", age);
    await remote.put(key, Buffer.from("x"));
    const bucket = key.startsWith("public/") ? fake.open : fake.closed;
    bucket.get(key)!.at = new Date(Date.now() - age);
  };
  const noted = async () =>
    (await t.owner.query("select details from system_run where name = 'file-sweep'")).rows[0]!.details;
  beforeEach(() => {
    root = join(folder, `sweep-${form}-${Math.random()}`);
    stores.local = folderStore(root);
    stores.remote = form === "store" ? remote : null;
  });

  test("removes only old files that no row names", async () => {
    const { rows } = await t.owner.query(
      "insert into document (account_id, kind, storage_key) values ($1, 'title', $2) returning id",
      [(await t.signIn(`Sweep ${form}`)).id, `private/named-${form}`],
    );
    const stray = crypto.randomUUID();
    const old = 2 * DAY;
    for (const key of [`private/named-${form}`, `incoming/${rows[0].id}`]) await write(key, old);
    for (const key of [`public/${stray}/1.webp`, `leaving/${stray}/1.webp`, `incoming/${stray}`, ".removed/x/y"]) {
      await write(key, old);
    }
    await write("private/young", 60_000);
    // The picture and the video of a local advert have no row among the media.
    const [shown, film] = [crypto.randomUUID(), crypto.randomUUID()];
    await t.owner.query(
      `with b as (insert into business (account_id, name, category, about)
         select account_id, 'Sweep Painters', 'painter', 'We paint houses.' from document where id = $1 returning id, account_id)
       insert into campaign (view_paise, is_project, account_id, business_id, headline, body, opens, area, cells, budget_paise, starts_at, ends_at, picture, video_id, video_state)
       select 10, false, account_id, id, 'Walls like new', 'Two rooms in a day.', 'page', '{"circles": []}', '{}', 10000, now(), now() + interval '9 days',
         '/v1/files/' || $2 || '/advert.webp', $3::uuid, 'ready' from b`,
      [rows[0].id, shown, film],
    );
    for (const key of [`public/${shown}/advert.webp`, `public/${film}/small.mp4`]) await write(key, old);
    await sweepFiles(worker);
    expect((await keys(store())).sort()).toEqual(
      [
        `incoming/${rows[0].id}`,
        `private/named-${form}`,
        "private/young",
        `public/${shown}/advert.webp`,
        `public/${film}/small.mp4`,
      ].sort(),
    );
    expect(await noted()).toMatchObject({ removed: 3, unnamed: 3, stopped: false });
  });

  test("does nothing while a backup runs", async () => {
    await write("private/stray", 2 * DAY);
    const release = await store().hold();
    await sweepFiles(worker);
    expect(await keys(store(), "private")).toEqual(["private/stray"]);
    await release();
  });

  test("stops and says so when far too much would go", async () => {
    for (let number = 0; number < 101; number++) await write(`private/stray-${number}`, 2 * DAY);
    await expect(sweepFiles(worker)).rejects.toThrow("Nothing was removed");
    expect(await keys(store())).toHaveLength(101);
    expect(await noted()).toMatchObject({ unnamed: 101, removed: 0, stopped: true });
  });
});

test("a backup copies the files of the store one by one, and a restore puts them into a new store", {
  timeout: 120_000,
}, async () => {
  stores.remote = remote;
  await remote.put("private/paper", Buffer.from("sealed bytes"));
  await remote.put("public/p/1.webp", Buffer.from("picture"));
  const files = join(folder, "backup-files");
  await put(files, "private/not-moved", "still in the folder");
  const dir = join(folder, "backups");
  const pair = makeBackupKeys();
  const owner = `postgres://owner:dev-only@localhost:${PORT}`;
  const made = await backup({
    ownerUrl: `${owner}/${DATABASE}`,
    dir,
    publicKey: pair.publicKey,
    filesDir: files,
    store: remote,
    days: 35,
  });
  expect(made.files).toBe(3);

  const admin = new pg.Client({ connectionString: `${owner}/postgres` });
  await admin.connect();
  const name = `store_restore_${Date.now()}`;
  await admin.query(`create database ${name}`);
  const second = await fakeStore();
  try {
    const target = s3Store(second.settings);
    await restore({
      ownerUrl: `${owner}/${name}`,
      dir,
      privateKey: pair.privateKey,
      filesDir: join(folder, "restored"),
      store: target,
    });
    expect(await keys(target)).toEqual(["private/not-moved", "private/paper", "public/p/1.webp"]);
    expect(await text(target, "private/paper")).toBe("sealed bytes");
  } finally {
    await second.stop();
    await admin.query(`drop database ${name} with (force)`);
    await admin.end();
  }
});
