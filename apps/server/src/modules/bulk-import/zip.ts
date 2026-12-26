/**
 * Reads pictures from a ZIP archive that a stranger made. Nothing is unpacked to a path of its own
 * choosing: a file is read into memory, never past the size it declares.
 */
import { type FileHandle, open } from "node:fs/promises";
import { promisify } from "node:util";
import { inflateRaw } from "node:zlib";
import { settings } from "../../settings.ts";

const inflate = promisify(inflateRaw);

export const MOST_FILES = 5000;
const MOST_UNPACKED = 2 * settings.imports.archiveBytes;
const ARCHIVE = /\.(zip|jar|7z|rar|gz|tgz|tar|bz2|xz)$/i;
/** How the common archives begin, whatever their names say. */
const MARKS = ["504b0304", "1f8b", "52617221", "377abcaf"].map((hex) => Buffer.from(hex, "hex"));

export type Fault = "not_zip" | "too_many" | "too_large" | "path" | "link" | "nested" | "locked" | "damaged";
export class BadArchive extends Error {
  readonly fault: Fault;
  constructor(fault: Fault) {
    super(fault);
    this.fault = fault;
  }
}

export const FAULTS: Record<Fault, [string, string]> = {
  not_zip: ["This is not a ZIP archive that we can read", "यह ऐसी ZIP फ़ाइल नहीं है जिसे हम पढ़ सकें"],
  too_many: ["The archive holds too many files", "ZIP फ़ाइल में बहुत ज़्यादा फ़ाइलें हैं"],
  too_large: ["A file in the archive, or all together, is too large", "ZIP की कोई फ़ाइल या सब मिलाकर बहुत बड़ी हैं"],
  path: ["A file name in the archive points outside of it", "ZIP में किसी फ़ाइल का नाम उसके बाहर ले जाता है"],
  link: ["The archive holds a link instead of a file", "ZIP में फ़ाइल की जगह एक लिंक है"],
  nested: ["The archive holds another archive", "ZIP के अंदर एक और आर्काइव है"],
  locked: ["The archive is protected by a password", "ZIP फ़ाइल पर पासवर्ड लगा है"],
  damaged: ["The archive is damaged", "ZIP फ़ाइल खराब है"],
};

interface Entry {
  method: number;
  packed: number;
  size: number;
  at: number;
}

async function bytes(file: FileHandle, from: number, length: number): Promise<Buffer> {
  const data = Buffer.alloc(length);
  const { bytesRead } = await file.read(data, 0, length, from);
  if (bytesRead !== length) throw new BadArchive("damaged");
  return data;
}

/** The list at the end of the archive: how many files it names and where it lies. */
async function directory(file: FileHandle) {
  const { size } = await file.stat();
  const tail = await bytes(file, Math.max(0, size - 65_557), Math.min(size, 65_557));
  const end = tail.lastIndexOf(Buffer.from("504b0506", "hex"));
  if (end < 0 || end + 22 > tail.length) throw new BadArchive("not_zip");
  const count = tail.readUInt16LE(end + 10);
  const length = tail.readUInt32LE(end + 12);
  const from = tail.readUInt32LE(end + 16);
  // Also the larger form of the format, which marks its fields with these.
  if (count === 0xffff || count > MOST_FILES) throw new BadArchive("too_many");
  if (from + length > size || length > MOST_FILES * 1024) throw new BadArchive("damaged");
  return { count, data: await bytes(file, from, length) };
}

function entryName(name: string): string {
  if (name.includes("\\") || name.includes("\0") || /^([a-z]:|\/)/i.test(name) || name.split("/").includes("..")) {
    throw new BadArchive("path");
  }
  if (ARCHIVE.test(name)) throw new BadArchive("nested");
  return name;
}

async function list(file: FileHandle): Promise<Map<string, Entry | null>> {
  const { count, data } = await directory(file);
  const entries = new Map<string, Entry | null>();
  let at = 0;
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw new BadArchive("damaged");
    if (data.readUInt16LE(at + 8) & 1) throw new BadArchive("locked");
    const method = data.readUInt16LE(at + 10);
    const packed = data.readUInt32LE(at + 20);
    const size = data.readUInt32LE(at + 24);
    const nameLength = data.readUInt16LE(at + 28);
    const next = at + 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
    // Made on Unix, the upper half holds the kind of the file.
    const unix = data.readUInt8(at + 5) === 3;
    if (unix && ((data.readUInt32LE(at + 38) >>> 16) & 0xf000) === 0xa000) throw new BadArchive("link");
    const name = entryName(data.toString("utf8", at + 46, at + 46 + nameLength));
    const where = data.readUInt32LE(at + 42);
    at = next;
    if (name.endsWith("/")) continue;
    total += size;
    if (size > settings.upload.photo.bytes || packed > size + 65_536 || total > MOST_UNPACKED) {
      throw new BadArchive("too_large");
    }
    if (method !== 0 && method !== 8) throw new BadArchive("not_zip");
    const key = name.toLowerCase();
    // Two names that differ only in capitals mean no single file.
    entries.set(key, entries.has(key) ? null : { method, packed, size, at: where });
  }
  return entries;
}

async function content(file: FileHandle, entry: Entry): Promise<Buffer> {
  const head = await bytes(file, entry.at, 30);
  if (head.readUInt32LE(0) !== 0x04034b50) throw new BadArchive("damaged");
  const start = entry.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  const packed = await bytes(file, start, entry.packed);
  let data = packed;
  if (entry.method === 8) {
    try {
      data = await inflate(packed, { maxOutputLength: Math.max(1, entry.size) });
    } catch {
      throw new BadArchive("damaged");
    }
  }
  if (data.length !== entry.size) throw new BadArchive("damaged");
  if (MARKS.some((mark) => data.subarray(0, mark.length).equals(mark))) throw new BadArchive("nested");
  return data;
}

export interface Archive {
  /** The whole name of the one file a row means, by its path or by its last part. Null when none or several fit. */
  find(name: string): string | null;
  read(name: string): Promise<Buffer>;
}

export async function withArchive<T>(path: string, work: (archive: Archive) => Promise<T>): Promise<T> {
  const file = await open(path, "r");
  try {
    const entries = await list(file);
    const short = new Map<string, string | null>();
    for (const name of entries.keys()) {
      const last = name.slice(name.lastIndexOf("/") + 1);
      short.set(last, short.has(last) ? null : name);
    }
    return await work({
      find: (name) => {
        const key = name.toLowerCase();
        const whole = entries.has(key) ? key : short.get(key);
        return whole && entries.get(whole) ? whole : null;
      },
      read: (name) => content(file, entries.get(name)!),
    });
  } finally {
    await file.close();
  }
}
