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
      size = Number(head.readBigUInt64BE(8));
      header = 16;
    } else if (size === 0) size = to - at;
    if (size < header || at + size > to || list.length > 10_000) return null;
    list.push({ type: head.toString("latin1", 4, 8), at, header, size });
    at += size;
  }
  return list;
}

/** Turns a box into free space of the same length, so nothing else in the file moves. */
async function blank(file: FileHandle, box: Box) {
  await file.write(Buffer.from("free"), 0, 4, box.at + 4);
  const zeros = Buffer.alloc(Math.min(2 ** 20, box.size - box.header));
  for (let at = box.at + box.header; at < box.at + box.size; at += zeros.length) {
    await file.write(zeros, 0, Math.min(zeros.length, box.at + box.size - at), at);
  }
}

const HIDDEN = new Set(["udta", "meta", "uuid"]);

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
      // Drones and action cameras write a full flight path in extra tracks.
      else if (kind !== "soun" && kind !== "tmcd") return "extra_data_track";
      for (const box of parts) if (HIDDEN.has(box.type)) await blank(file, box);
    }
    if (!pictures) return "not_a_video";
    for (const box of [...inside, ...top]) if (HIDDEN.has(box.type)) await blank(file, box);
    return null;
  });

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
      };
      const outside = [...(model.buffers ?? []), ...(model.images ?? [])].some(
        (part) => part.uri && !part.uri.startsWith("data:"),
      );
      return outside ? "outside_files" : model.meshes?.length ? null : "not_a_model";
    } catch {
      return "damaged";
    }
  });
