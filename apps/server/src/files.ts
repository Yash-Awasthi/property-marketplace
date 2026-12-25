import { createDecipheriv } from "node:crypto";
import { createReadStream } from "node:fs";
import { type FileHandle, mkdir, open, readFile, rename, stat, statfs, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { decryptFile, sha256 } from "./crypto.ts";
import { env } from "./env.ts";
import { removeOrHold } from "./file-hold.ts";

const root = resolve(env.FILES_DIR);

/** Local disk today. Any object store can replace these few functions. */
export function pathOf(key: string): string {
  const path = resolve(root, key);
  if (!path.startsWith(root + sep)) throw new Error("file key leaves the storage folder");
  return path;
}
export const publicRoot = join(root, "public");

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

/**
 * Writes a part of an upload at its exact place and returns the new length.
 * Bytes that arrived before a dropped connection are kept, so the sender can continue.
 * A fault of our disk is thrown.
 */
export async function writePart(key: string, offset: number, body: Readable, most: number): Promise<number> {
  const path = pathOf(key);
  await mkdir(dirname(path), { recursive: true });
  const file = await open(path, offset === 0 ? "w" : "r+");
  let at = offset;
  try {
    // Read by hand: only a fault of the sender's side may be passed over.
    const chunks = (body as AsyncIterable<Buffer>)[Symbol.asyncIterator]();
    for (;;) {
      const next = await chunks.next().catch(() => null);
      if (!next || next.done) break;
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
    await file.close();
  }
  return at;
}

export async function save(key: string, data: Buffer): Promise<void> {
  const path = pathOf(key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data, { flush: true });
}

/** Moves a file or folder. Nothing happens if it is not there. */
export async function move(from: string, to: string): Promise<void> {
  await mkdir(dirname(pathOf(to)), { recursive: true });
  await rename(pathOf(from), pathOf(to)).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}

export const load = (key: string) => readFile(pathOf(key));
export const stream = (key: string) => createReadStream(pathOf(key));
export const size = async (key: string) => (await stat(pathOf(key))).size;
export const remove = (key: string) => removeOrHold(root, pathOf(key));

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
  const file = await open(pathOf(key));
  const head = Buffer.alloc(SEALED.body);
  try {
    await file.read(head, 0, head.length, 0);
  } finally {
    await file.close();
  }
  const number = head.subarray(SEALED.number, SEALED.iv);
  const made = head.subarray(0, SEALED.number).toString() === SEALED.mark && keys.find((k) => k.number.equals(number));
  // Files of the older layout are opened whole.
  if (!made) return Readable.from([decryptFile(await load(key))]);
  const decipher = createDecipheriv("aes-256-gcm", made.key, head.subarray(SEALED.iv, SEALED.tag));
  decipher.setAuthTag(head.subarray(SEALED.tag, SEALED.body));
  const source = createReadStream(pathOf(key), { start: SEALED.body });
  source.on("error", (error) => decipher.destroy(error));
  return source.pipe(decipher);
}
