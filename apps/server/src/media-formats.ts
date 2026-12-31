import { copyFile, type FileHandle, mkdir, open } from "node:fs/promises";
import { dirname } from "node:path";

async function copyThen(from: string, to: string, work: (file: FileHandle, size: number) => Promise<string | null>) {
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, to);
  const file = await open(to, "r+");
  try {
    return await work(file, (await file.stat()).size);
  } finally {
    await file.close();
  }
}

const read = async (file: FileHandle, at: number, length: number) => {
  const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, at);
  return buffer.subarray(0, bytesRead);
};

interface Box {
  type: string;
  at: number;
  header: number;
  size: number;
}

/** The boxes an MP4 or MOV file is made of, or null when the file is damaged. */
async function boxes(file: FileHandle, from: number, to: number): Promise<Box[] | null> {
  const list: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    const head = await read(file, at, 16);
    if (head.length < 8) return null;
    let size = head.readUInt32BE(0);
    let header = 8;
    if (size === 1) {
      if (head.length < 16) return null;
      size = Number(head.readBigUInt64BE(8));
      header = 16;
    } else if (size === 0) size = to - at;
    if (size < header || at + size > to || list.length > 10_000) return null;
    list.push({ type: head.toString("latin1", 4, 8), at, header, size });
    at += size;
  }
  return list;
}

const zeros = Buffer.alloc(2 ** 20);
async function clear(file: FileHandle, from: number, length: number) {
  for (let done = 0; done < length; done += zeros.length) {
    await file.write(zeros, 0, Math.min(zeros.length, length - done), from + done);
  }
}

/** Turns a box into free space of the same length, so nothing else in the file moves. */
async function blank(file: FileHandle, box: Box) {
  await file.write(Buffer.from("free"), 0, 4, box.at + 4);
  await clear(file, box.at + box.header, box.size - box.header);
}

const HIDDEN = new Set(["udta", "meta", "uuid"]);

async function child(file: FileHandle, parent: Box | undefined, ...types: string[]) {
  if (!parent) return undefined;
  const list = await boxes(file, parent.at + parent.header, parent.at + parent.size);
  return list?.find((box) => types.includes(box.type));
}

const table = async (file: FileHandle, box: Box) => {
  if (box.size > 2 ** 24) throw new RangeError("table too long");
  return read(file, box.at + box.header, box.size - box.header);
};

/** Writes zeros over the samples of a track, wherever in the media data they lie. */
async function wipe(file: FileHandle, track: Box, data: Box[]) {
  const stbl = await child(file, await child(file, await child(file, track, "mdia"), "minf"), "stbl");
  const [stsz, stco, stsc] = [
    await child(file, stbl, "stsz"),
    await child(file, stbl, "stco", "co64"),
    await child(file, stbl, "stsc"),
  ];
  if (!stsz || !stco || !stsc) return;
  const [sizes, offsets, runs] = [await table(file, stsz), await table(file, stco), await table(file, stsc)];
  const wide = stco.type === "co64";
  const each = sizes.readUInt32BE(4);
  const samples = sizes.readUInt32BE(8);
  const chunks = offsets.readUInt32BE(4);
  const groups = runs.readUInt32BE(4);
  // A count that its table cannot hold would keep the worker busy for nothing.
  if (
    (!each && 12 + samples * 4 > sizes.length) ||
    8 + chunks * (wide ? 8 : 4) > offsets.length ||
    8 + groups * 12 > runs.length
  ) {
    throw new RangeError("count too large");
  }
  let left = data.reduce((sum, box) => sum + box.size, 0);
  let sample = 0;
  let run = 0;
  for (let chunk = 0; chunk < chunks; chunk++) {
    while (run + 1 < groups && runs.readUInt32BE(8 + (run + 1) * 12) <= chunk + 1) run++;
    const last = Math.min(samples, sample + runs.readUInt32BE(12 + run * 12));
    let length = each * (last - sample);
    if (!each) for (let i = sample; i < last; i++) length += sizes.readUInt32BE(12 + i * 4);
    sample = last;
    const at = wide ? Number(offsets.readBigUInt64BE(8 + chunk * 8)) : offsets.readUInt32BE(8 + chunk * 4);
    // Only inside the media data, so a false table cannot damage the rest.
    const inside = data.some((box) => at >= box.at + box.header && at + length <= box.at + box.size);
    if (!inside || !length) continue;
    // Chunks that lie over each other could be written for ever.
    left -= length;
    if (left < 0) throw new RangeError("samples lie over each other");
    await clear(file, at, length);
  }
}

/**
 * Checks that a file really is an MP4 or MOV movie and blanks the places where
 * phones and drones write position, owner and device. The pictures are not changed.
 */
export const cleanMovie = (from: string, to: string) =>
  copyThen(from, to, async (file, size) => {
    const top = await boxes(file, 0, size);
    if (top?.[0]?.type !== "ftyp") return "not_a_video";
    const movie = top.find((box) => box.type === "moov");
    if (!movie || !top.some((box) => box.type === "mdat")) return "not_a_video";
    const inside = await boxes(file, movie.at + movie.header, movie.at + movie.size);
    if (!inside) return "damaged";

    let pictures = false;
    for (const track of inside.filter((box) => box.type === "trak")) {
      const parts = await boxes(file, track.at + track.header, track.at + track.size);
      const mdia = parts?.find((box) => box.type === "mdia");
      const handler =
        mdia && (await boxes(file, mdia.at + mdia.header, mdia.at + mdia.size))?.find((box) => box.type === "hdlr");
      if (!parts || !handler) return "damaged";
      const kind = (await read(file, handler.at + handler.header + 8, 4)).toString("latin1");
      if (kind === "vide") pictures = true;
      // Drones, action cameras and phones write positions in extra tracks. The track and its data go.
      else if (kind !== "soun" && kind !== "tmcd") {
        try {
          await wipe(
            file,
            track,
            top.filter((box) => box.type === "mdat"),
          );
        } catch (error) {
          if (error instanceof RangeError) return "damaged";
          throw error;
        }
        await blank(file, track);
        continue;
      }
      for (const box of parts) if (HIDDEN.has(box.type)) await blank(file, box);
    }
    if (!pictures) return "not_a_video";
    for (const box of [...inside, ...top]) if (HIDDEN.has(box.type)) await blank(file, box);
    return null;
  });

const HEIF = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

/** What a phone file is, by its first 64 bytes, when it is one that gets converted. */
export function sourceOf(head: Buffer): "image/heic" | "video/mp4" | "video/quicktime" | "video/webm" | null {
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return "video/webm";
  const type = head.toString("latin1", 4, 8);
  // Old QuickTime files begin with the movie itself.
  if (type === "moov" || type === "mdat" || type === "wide") return "video/quicktime";
  if (type !== "ftyp") return null;
  const brand = head.toString("latin1", 8, 12);
  const others = head.toString("latin1", 16, Math.max(16, Math.min(head.length, head.readUInt32BE(0))));
  // AVIF shares the box layout and some of the names.
  if (brand === "avif" || brand === "avis" || others.includes("avif")) return null;
  if (HEIF.has(brand)) return "image/heic";
  return brand === "qt  " ? "video/quicktime" : "video/mp4";
}

/** Unpacking these takes code from elsewhere, which the policy of our pages does not let run. */
const PACKED = /^(KHR_draco_mesh_compression|(EXT|KHR)_meshopt_compression|KHR_texture_basisu)$/;

/** Accepts one self-contained GLB file. A model that loads other addresses could track visitors. */
export const cleanGlb = (from: string, to: string) =>
  copyThen(from, to, async (file, size) => {
    const head = await read(file, 0, 20);
    if (head.length < 20 || head.toString("latin1", 0, 4) !== "glTF" || head.readUInt32LE(4) !== 2)
      return "not_a_model";
    const length = head.readUInt32LE(12);
    if (head.readUInt32LE(8) !== size || head.toString("latin1", 16, 20) !== "JSON" || length > size || length > 5e7) {
      return "damaged";
    }
    try {
      const model = JSON.parse((await read(file, 20, length)).toString("utf8")) as {
        buffers?: { uri?: string }[];
        images?: { uri?: string }[];
        meshes?: unknown[];
        extensionsUsed?: string[];
        extensionsRequired?: string[];
      };
      if ([...(model.extensionsUsed ?? []), ...(model.extensionsRequired ?? [])].some((name) => PACKED.test(name)))
        return "model_packed";
      const outside = [...(model.buffers ?? []), ...(model.images ?? [])].some(
        (part) => part.uri && !part.uri.startsWith("data:"),
      );
      return outside ? "outside_files" : model.meshes?.length ? null : "not_a_model";
    } catch {
      return "damaged";
    }
  });
