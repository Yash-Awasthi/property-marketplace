/**
 * Where files lie: a folder of this server, or two buckets of an S3-compatible store that all
 * servers share. A key starting with public/ is for everyone, every other key is private.
 */
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, open, readdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { Readable } from "node:stream";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  type ListMultipartUploadsCommandOutput,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { HELD, holdFiles, MARKER, removeOrHold, STALE } from "./file-hold.ts";

export interface Entry {
  key: string;
  size: number;
  at: Date;
}

export interface Store {
  put: (key: string, data: Buffer | { path: string }) => Promise<void>;
  /** From byte `from` to byte `to`, both counted. */
  open(key: string, from?: number, to?: number): Promise<Readable>;
  size(key: string): Promise<number>;
  /** A file or a folder. Nothing happens if it is not there. */
  move: (from: string, to: string) => Promise<void>;
  /** A file or a folder. While a backup runs it is only set aside. */
  remove(key: string): Promise<void>;
  list(prefix?: string): AsyncGenerator<Entry>;
  /** Until the result is called, removed files are kept for the backup. */
  hold(): Promise<() => Promise<void>>;
  /** Whether a backup holds removed files now. */
  busy(): Promise<boolean>;
}

/** Uploads that the browser sends to the store itself, in parts. */
export interface SharedStore extends Store {
  /** How many bytes of the upload the store has, counted in whole parts from the start. */
  sent(key: string, total: number): Promise<number>;
  /** A signed address for the part that starts at `offset`. It takes exactly that many bytes. */
  partAddress(key: string, offset: number, total: number): Promise<{ url: string; length: number }>;
  /** Joins the parts. False when the file is not complete. */
  finish(key: string, total: number): Promise<boolean>;
  unfinished(): AsyncGenerator<{ key: string; at: Date; abort: () => Promise<void> }>;
}

/** The message is kept with a failed job, so that such a try is not counted against the file. */
export const STORE_DOWN = "the file store is not reachable";
export class StoreDown extends Error {
  constructor(cause?: unknown) {
    super(STORE_DOWN, { cause });
  }
}

export const PART = 8 * 2 ** 20;
export const LINK_SECONDS = 900;
const BEAT = 30_000;
const TYPES: Record<string, string> = { webp: "image/webp", mp4: "video/mp4", glb: "model/gltf-binary" };

export const missing = (key: string) => Object.assign(new Error(`${key} is not stored`), { code: "ENOENT" });
export const isMissing = (error: unknown) => (error as { code?: string }).code === "ENOENT";

export function pathIn(root: string, key: string): string {
  const path = resolve(root, key);
  if (!path.startsWith(resolve(root) + sep)) throw new Error("file key leaves the storage folder");
  return path;
}

export function folderStore(folder: string): Store {
  const root = resolve(folder);
  const at = (key: string) => pathIn(root, key);
  async function* walk(path: string): AsyncGenerator<Entry> {
    const entries = await readdir(path, { withFileTypes: true }).catch((error) => {
      if (isMissing(error)) return [];
      throw error;
    });
    for (const entry of entries) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) yield* walk(child);
      else {
        const info = await stat(child).catch(() => null);
        if (info) yield { key: relative(root, child).split(sep).join("/"), size: info.size, at: info.mtime };
      }
    }
  }
  return {
    async put(key, data) {
      await mkdir(dirname(at(key)), { recursive: true });
      if (Buffer.isBuffer(data)) await writeFile(at(key), data, { flush: true });
      else await copyFile(data.path, at(key));
    },
    open: async (key, from = 0, to) => (await open(at(key))).createReadStream({ start: from, end: to }),
    size: async (key) => (await stat(at(key))).size,
    async move(from, to) {
      await mkdir(dirname(at(to)), { recursive: true });
      await rename(at(from), at(to)).catch((error) => {
        if (!isMissing(error)) throw error;
      });
    },
    remove: (key) => removeOrHold(root, at(key)),
    list: (prefix) => walk(prefix ? at(prefix) : root),
    hold: () => holdFiles(root),
    async busy() {
      const marker = await stat(join(root, MARKER)).catch(() => null);
      return !!marker && Date.now() - marker.mtimeMs < STALE;
    },
  };
}

export interface StoreSettings {
  endpoint: string;
  region: string;
  open: { bucket: string; keyId: string; secret: string };
  closed: { bucket: string; keyId: string; secret: string };
}

export function s3Store(settings: StoreSettings): SharedStore {
  const side = ({ bucket, keyId, secret }: StoreSettings["open"]) => ({
    bucket,
    client: new S3Client({
      endpoint: settings.endpoint,
      region: settings.region,
      forcePathStyle: true,
      credentials: { accessKeyId: keyId, secretAccessKey: secret },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      requestHandler: { connectionTimeout: 5000, requestTimeout: 600_000 },
    }),
  });
  const open = side(settings.open);
  const closed = side(settings.closed);
  const sideOf = (key: string) => (key === "public" || key.startsWith("public/") ? open : closed);

  const run = <T>(key: string, work: () => Promise<T>): Promise<T> =>
    work().catch((error) => {
      if (["NoSuchKey", "NotFound", "NoSuchUpload"].includes(error.name)) throw missing(key);
      throw new StoreDown(error);
    });

  const described = (key: string) => ({
    ContentType: TYPES[key.slice(key.lastIndexOf(".") + 1)] ?? "application/octet-stream",
    CacheControl: sideOf(key) === open ? "public, max-age=86400, s-maxage=604800" : "no-store",
  });

  async function write(key: string, body: Buffer | Readable, length: number) {
    const { client, bucket } = sideOf(key);
    await run(key, () =>
      client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentLength: length, ...described(key) }),
      ),
    );
  }

  async function read(key: string, range?: string) {
    const { client, bucket } = sideOf(key);
    return run(key, () => client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range })));
  }

  async function size(key: string) {
    const { client, bucket } = sideOf(key);
    const head = await run(key, () => client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })));
    return head.ContentLength!;
  }

  const erase = (key: string) => {
    const { client, bucket } = sideOf(key);
    return run(key, () => client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })));
  };

  async function* listIn({ client, bucket }: typeof open, prefix: string): AsyncGenerator<Entry> {
    let token: string | undefined;
    do {
      const page = await run(prefix, () =>
        client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })),
      );
      for (const item of page.Contents ?? []) yield { key: item.Key!, size: item.Size!, at: item.LastModified! };
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
  }

  async function* list(prefix = ""): AsyncGenerator<Entry> {
    if (prefix) yield* listIn(sideOf(prefix), prefix);
    else for (const where of [open, closed]) yield* listIn(where, "");
  }

  async function under(key: string): Promise<string[]> {
    const found: string[] = [];
    for await (const entry of list(key)) {
      if (entry.key === key || entry.key.startsWith(`${key}/`)) found.push(entry.key);
    }
    return found;
  }

  async function moveOne(from: string, to: string) {
    const source = sideOf(from);
    const target = sideOf(to);
    // The two buckets have their own keys, so between them the bytes pass through this server.
    if (source === target) {
      await run(from, () =>
        target.client.send(
          new CopyObjectCommand({
            Bucket: target.bucket,
            Key: to,
            CopySource: `${source.bucket}/${from.split("/").map(encodeURIComponent).join("/")}`,
          }),
        ),
      );
    } else {
      const found = await read(from);
      await write(to, found.Body as Readable, found.ContentLength!);
    }
    await erase(from);
  }

  async function move(from: string, to: string) {
    for (const key of await under(from)) {
      await moveOne(key, to + key.slice(from.length)).catch((error) => {
        if (!isMissing(error)) throw error;
      });
    }
  }

  async function busy() {
    const { client, bucket } = closed;
    const head = await run(MARKER, () => client.send(new HeadObjectCommand({ Bucket: bucket, Key: MARKER }))).catch(
      (error) => {
        if (isMissing(error)) return null;
        throw error;
      },
    );
    return !!head && Date.now() - head.LastModified!.getTime() < STALE;
  }

  const purgeHeld = async () => {
    for (const key of await under(HELD)) await erase(key);
  };

  async function uploadId(key: string): Promise<string | undefined> {
    const { client, bucket } = sideOf(key);
    const page = await run(key, () => client.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: key })));
    return (page.Uploads ?? [])
      .filter((upload) => upload.Key === key)
      .sort((a, b) => a.Initiated!.getTime() - b.Initiated!.getTime())[0]?.UploadId;
  }

  /** The whole parts from the first one on. */
  async function parts(key: string, id: string, total: number) {
    const { client, bucket } = sideOf(key);
    const found = new Map<number, { PartNumber: number; ETag: string; Size: number }>();
    let marker: string | undefined;
    do {
      const page = await run(key, () =>
        client.send(new ListPartsCommand({ Bucket: bucket, Key: key, UploadId: id, PartNumberMarker: marker })),
      );
      for (const part of page.Parts ?? []) found.set(part.PartNumber!, part as never);
      marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
    } while (marker);
    const whole: { PartNumber: number; ETag: string }[] = [];
    let bytes = 0;
    for (let number = 1; bytes < total; number++) {
      const part = found.get(number);
      if (part?.Size !== Math.min(PART, total - bytes)) break;
      whole.push({ PartNumber: number, ETag: part.ETag });
      bytes += part.Size;
    }
    return { whole, bytes };
  }

  const complete = (key: string, total: number) =>
    size(key).then(
      (found) => found === total,
      (error) => {
        if (isMissing(error)) return false;
        throw error;
      },
    );

  return {
    async put(key, data) {
      if (Buffer.isBuffer(data)) await write(key, data, data.length);
      else await write(key, createReadStream(data.path), (await stat(data.path)).size);
    },
    open: async (key, from = 0, to) =>
      (await read(key, from || to !== undefined ? `bytes=${from}-${to ?? ""}` : undefined)).Body as Readable,
    size,
    move,
    async remove(key) {
      if (await busy()) return move(key, `${HELD}/${randomUUID()}/${key}`);
      for (const found of await under(key)) await erase(found);
    },
    list,
    busy,
    async hold() {
      // Left by a run that stopped.
      await purgeHeld();
      const mark = () => write(MARKER, Buffer.alloc(0), 0);
      await mark();
      const beat = setInterval(() => void mark().catch((error) => console.error(error.message)), BEAT);
      return async () => {
        clearInterval(beat);
        await erase(MARKER);
        await purgeHeld();
      };
    },
    async sent(key, total) {
      const id = await uploadId(key);
      if (id) return (await parts(key, id, total)).bytes;
      return (await complete(key, total)) ? total : 0;
    },
    async partAddress(key, offset, total) {
      const { client, bucket } = sideOf(key);
      const id =
        (await uploadId(key)) ??
        (await run(key, () => client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key })))).UploadId!;
      const length = Math.min(PART, total - offset);
      const part = new UploadPartCommand({
        Bucket: bucket,
        Key: key,
        UploadId: id,
        PartNumber: offset / PART + 1,
        ContentLength: length,
      });
      const url = await getSignedUrl(client, part, {
        expiresIn: LINK_SECONDS,
        signableHeaders: new Set(["content-length"]),
      });
      return { url, length };
    },
    async finish(key, total) {
      const id = await uploadId(key);
      if (id) {
        const { whole, bytes } = await parts(key, id, total);
        if (bytes !== total) return false;
        const { client, bucket } = sideOf(key);
        await run(key, () =>
          client.send(
            new CompleteMultipartUploadCommand({
              Bucket: bucket,
              Key: key,
              UploadId: id,
              MultipartUpload: { Parts: whole },
            }),
          ),
        );
      }
      return complete(key, total);
    },
    async *unfinished() {
      const { client, bucket } = closed;
      let page: ListMultipartUploadsCommandOutput | undefined;
      do {
        const from: { KeyMarker?: string; UploadIdMarker?: string } = {
          KeyMarker: page?.NextKeyMarker,
          UploadIdMarker: page?.NextUploadIdMarker,
        };
        page = await run("incoming", () =>
          client.send(new ListMultipartUploadsCommand({ Bucket: bucket, Prefix: "incoming/", ...from })),
        );
        for (const upload of page.Uploads ?? []) {
          yield {
            key: upload.Key!,
            at: upload.Initiated!,
            abort: async () => {
              await run(upload.Key!, () =>
                client.send(
                  new AbortMultipartUploadCommand({ Bucket: bucket, Key: upload.Key, UploadId: upload.UploadId }),
                ),
              );
            },
          };
        }
      } while (page.IsTruncated);
    },
  };
}
