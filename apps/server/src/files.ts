import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { Readable } from "node:stream";
import { env } from "./env.ts";

const root = resolve(env.FILES_DIR);

/** Local disk today. Any object store can replace these few functions. */
export function pathOf(key: string): string {
  const path = resolve(root, key);
  if (!path.startsWith(root + sep)) throw new Error("file key leaves the storage folder");
  return path;
}
export const publicRoot = join(root, "public");

/**
 * Writes a part of an upload at its exact place and returns the new length.
 * Bytes that arrived before a dropped connection are kept, so the sender can continue.
 */
export async function writePart(key: string, offset: number, body: Readable, most: number): Promise<number> {
  const path = pathOf(key);
  await mkdir(dirname(path), { recursive: true });
  const file = await open(path, offset === 0 ? "w" : "r+");
  let at = offset;
  try {
    for await (const chunk of body as AsyncIterable<Buffer>) {
      if (at + chunk.length > most) throw Object.assign(new Error("too large"), { code: "TOO_LARGE" });
      await file.write(chunk, 0, chunk.length, at);
      at += chunk.length;
    }
  } catch (error) {
    if ((error as { code?: string }).code === "TOO_LARGE") throw error;
  } finally {
    // The database will promise these bytes exist, so they must be on the disk first.
    await file.sync();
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
export const remove = (key: string) => rm(pathOf(key), { recursive: true, force: true });
