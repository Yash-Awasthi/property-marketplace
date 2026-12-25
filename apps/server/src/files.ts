import { createDecipheriv } from "node:crypto";
import { constants, createWriteStream, existsSync } from "node:fs";
import { copyFile, type FileHandle, mkdir, mkdtemp, open, rename, rm, statfs, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { decryptFile, sha256 } from "./crypto.ts";
import { env } from "./env.ts";
import { folderStore, isMissing, pathIn, type SharedStore, StoreDown, s3Store } from "./object-store.ts";

const root = resolve(env.FILES_DIR);

function shared(): SharedStore | null {
  if (!env.STORE_ENDPOINT) return null;
  const side = (bucket?: string, keyId?: string, secret?: string) => {
    if (!bucket || !keyId || !secret) throw new Error("Every STORE_ setting of both buckets is needed");
    return { bucket, keyId, secret };
  };
  if (!env.STORE_PUBLIC_URL) throw new Error("STORE_PUBLIC_URL is needed with the file store");
  return s3Store({
    endpoint: env.STORE_ENDPOINT,
    region: env.STORE_REGION,
    open: side(env.STORE_PUBLIC_BUCKET, env.STORE_PUBLIC_KEY_ID, env.STORE_PUBLIC_SECRET),
    closed: side(env.STORE_PRIVATE_BUCKET, env.STORE_PRIVATE_KEY_ID, env.STORE_PRIVATE_SECRET),
  });
}

/**
 * With a shared store, the folder holds only what was there before it. Both are changed, and what
 * the store does not have is read from the folder, until the files are moved. Tests replace `remote`.
 */
export const stores = { local: folderStore(root), remote: shared() };

/** Written by the move when every file is in the store. */
export const MOVED = ".moved";
export const moved = () => existsSync(join(root, MOVED));

export const pathOf = (key: string): string => pathIn(root, key);
export const publicRoot = join(root, "public");

/** The address that pages carry for a public file. With the store it leads to the edge. */
export const publicAddress = (id: string, name: string) =>
  stores.remote ? `${env.STORE_PUBLIC_URL!.replace(/\/$/, "")}/public/${id}/${name}` : `/v1/files/${id}/${name}`;

/** Kept together so that a test can stand in for a full or broken disk. */
export const disk = {
  write: (file: FileHandle, chunk: Buffer, from: number, at: number) =>
    file.write(chunk, from, chunk.length - from, at),
  async freeShare(): Promise<number> {
    await mkdir(root, { recursive: true });
    const { bavail, blocks } = await statfs(root);
    return bavail / blocks;
  },
};

export class TooLarge extends Error {}

/** Who writes each upload now. A sender that was overtaken by a newer request stops, and does not touch its bytes. */
const writers = new Map<string, symbol>();

/**
 * Writes a part of an upload at its exact place and returns the new length.
 * Bytes that arrived before a dropped connection are kept, so the sender can continue.
 * A fault of our disk is thrown.
 */
export async function writePart(key: string, offset: number, body: Readable, most: number): Promise<number> {
  const path = pathOf(key);
  await mkdir(dirname(path), { recursive: true });
  const me = Symbol(key);
  writers.set(key, me);
  const file = await open(path, offset === 0 ? "w" : "r+").catch((error) => {
    if (writers.get(key) === me) writers.delete(key);
    throw error;
  });
  let at = offset;
  try {
    // Read by hand: only a fault of the sender's side may be passed over.
    const chunks = (body as AsyncIterable<Buffer>)[Symbol.asyncIterator]();
    for (;;) {
      const next = await chunks.next().catch(() => null);
      if (!next || next.done || writers.get(key) !== me) break;
      const chunk = next.value;
      if (at + chunk.length > most) throw new TooLarge("too large");
      for (let done = 0; done < chunk.length; ) {
        const { bytesWritten } = await disk.write(file, chunk, done, at);
        if (!bytesWritten) throw new Error("the disk takes no more bytes");
        done += bytesWritten;
        at += bytesWritten;
      }
    }
    // The database will promise these bytes exist, so they must be on the disk first.
    await file.sync();
  } finally {
    if (writers.get(key) === me) writers.delete(key);
    await file.close();
  }
  return at;
}

export const save = (key: string, data: Buffer) => (stores.remote ?? stores.local).put(key, data);

/** Replaces a file in one step, so a power cut leaves the old file or the new one. */
export async function replace(key: string, data: Buffer): Promise<void> {
  if (stores.remote) return stores.remote.put(key, data);
  const path = pathOf(key);
  await writeFile(`${path}.new`, data, { flush: true });
  await rename(`${path}.new`, path);
}

/** Moves a file or folder. Nothing happens if it is not there. */
export async function move(from: string, to: string): Promise<void> {
  await stores.remote?.move(from, to);
  await stores.local.move(from, to);
}

export async function remove(key: string): Promise<void> {
  await stores.remote?.remove(key);
  await stores.local.remove(key);
}

function fromEither<T>(read: (store: typeof stores.local) => Promise<T>): Promise<T> {
  if (!stores.remote) return read(stores.local);
  return read(stores.remote).catch((error) => {
    if (!isMissing(error)) throw error;
    return read(stores.local);
  });
}

export const stream = (key: string, from?: number, to?: number) => fromEither((store) => store.open(key, from, to));
export const size = (key: string) => fromEither((store) => store.size(key));

/** A body that breaks off on the way is the store's fault, never the file's. */
const fromStore = <T>(work: Promise<T>) =>
  work.catch((error) => {
    throw stores.remote && !isMissing(error) ? new StoreDown(error) : error;
  });
export const load = async (key: string) => fromStore(buffer(await stream(key)));

/** A folder of its own for a short while, always removed. */
export async function inTemp<T>(work: (path: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "marketplace-file-"));
  try {
    return await work(join(folder, "file"));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** For tools that need a path. A file that is not stored gives a path with nothing there. */
export async function withCopy<T>(key: string, work: (path: string) => Promise<T>): Promise<T> {
  if (!stores.remote) return work(pathOf(key));
  return inTemp(async (path) => {
    await fromStore(stream(key).then((source) => pipeline(source, createWriteStream(path)))).catch((error) => {
      if (!isMissing(error)) throw error;
    });
    return work(path);
  });
}

/**
 * The same, but never the stored file itself. An upload can still be written to by a request that began before it
 * was complete, and every check has to see the same bytes.
 */
export async function withOwnCopy<T>(key: string, work: (path: string) => Promise<T>): Promise<T> {
  if (stores.remote) return withCopy(key, work);
  return inTemp(async (path) => {
    await copyFile(pathOf(key), path, constants.COPYFILE_FICLONE).catch((error) => {
      if (!isMissing(error)) throw error;
    });
    return work(path);
  });
}

/** For tools that write a file. What they wrote is kept unless they name a problem. */
export async function withOutput<T>(key: string, work: (path: string) => Promise<T | null>): Promise<T | null> {
  const { remote } = stores;
  if (!remote) return work(pathOf(key));
  return inTemp(async (path) => {
    const problem = await work(path);
    if (!problem) await remote.put(key, { path });
    return problem;
  });
}

// The layout written by encryptFile: mark, key number, iv, tag, then the text.
const SEALED = { mark: "NKS1", number: 4, iv: 8, tag: 20, body: 36 };
const keys = [env.DATA_KEY, ...env.DATA_KEYS_OLD].map((hex) => {
  const key = Buffer.from(hex, "hex");
  return { key, number: sha256(Buffer.concat([Buffer.from("key number"), key])).subarray(0, 4) };
});

/**
 * Opens an encrypted file as a stream. A changed file is noticed at its end,
 * and the stream then fails, so the reader never gets a complete answer.
 */
export async function openSealed(key: string): Promise<Readable> {
  const head = await buffer(await stream(key, 0, SEALED.body - 1));
  const number = head.subarray(SEALED.number, SEALED.iv);
  const made = head.subarray(0, SEALED.number).toString() === SEALED.mark && keys.find((k) => k.number.equals(number));
  // Files of the older layout are opened whole.
  if (!made) return Readable.from([decryptFile(await load(key))]);
  const decipher = createDecipheriv("aes-256-gcm", made.key, head.subarray(SEALED.iv, SEALED.tag));
  decipher.setAuthTag(head.subarray(SEALED.tag, SEALED.body));
  const source = await stream(key, SEALED.body);
  source.on("error", (error) => decipher.destroy(error));
  return source.pipe(decipher);
}
