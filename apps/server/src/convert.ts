/** Starts media-worker.ts for one file, with limits, and reads what it made. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, open, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "./env.ts";
import { sourceOf } from "./media-formats.ts";
import { bareEnv, killTree, watchMemory } from "./media-watch.ts";
import type { Job, Movie, Picture } from "./media-worker.ts";
import { settings, switches } from "./settings.ts";

/** The file cannot be converted. The message is the reason the seller reads. */
export class Unconvertible extends Error {}

const need = createRequire(import.meta.url);

/** Our own ffmpeg when VIDEO_CONVERTER names it, else on a developer's computer the one from npm. */
function installed(): string[] | null {
  const named = env.VIDEO_CONVERTER;
  if (named && existsSync(named)) return [named];
  // A server without it keeps to the old rules, and does not refuse every video.
  if (named) console.error("VIDEO_CONVERTER names no program");
  if (named || env.NODE_ENV === "production") return null;
  try {
    return [(need("@ffmpeg-installer/ffmpeg") as { path: string }).path];
  } catch {
    return null;
  }
}

/** Kept together so that a test can stand in for the converter and set small limits. */
export const converter = {
  program: installed,
  mostSeconds: 600,
  heic: { seconds: 90, bytes: 1.5 * 2 ** 30, pixels: 110_000_000 },
  video: { seconds: 1500, bytes: 2 * 2 ** 30, pixels: 40_000_000 },
  scan: { seconds: 300, bytes: 2 * 2 ** 30 },
};

const WORKER = fileURLToPath(new URL("./media-worker.ts", import.meta.url));

/** What the converter may open: itself, the file and its own folder. It has no network. */
function rights(job: Job): string[] {
  const library =
    job.task === "heic"
      ? [`${dirname(job.library)}/*`]
      : job.task === "scan"
        ? []
        : job.program.slice(1).filter(existsSync);
  // Only these two start a converter of their own.
  const starts = job.task === "video" || job.task === "frames";
  const reads = [
    WORKER,
    join(dirname(WORKER), "media-watch.ts"),
    join(dirname(WORKER), "scan-file.ts"),
    join(dirname(WORKER), "../package.json"),
    job.input,
    `${job.out}/*`,
    ...library,
    // The memory of the converter is read there.
    ...(starts && process.platform === "linux" ? ["/proc/*"] : []),
  ];
  return [
    "--permission",
    ...reads.map((path) => `--allow-fs-read=${path}`),
    `--allow-fs-write=${job.out}/*`,
    ...(starts ? ["--allow-child-process"] : []),
  ];
}

function start(job: Job, most: { seconds: number; bytes: number }): Promise<unknown> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [...rights(job), WORKER, JSON.stringify(job)], {
      env: bareEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
      windowsHide: true,
    });
    let [out, errors] = ["", ""];
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      out = (out + text).slice(0, 10_000);
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      errors = (errors + text).slice(-2000);
    });
    let ended: string | undefined;
    const end = (why: string) => {
      ended = why;
      killTree(child);
    };
    const timer = setTimeout(() => end("took too long"), most.seconds * 1000);
    const stop = child.pid ? watchMemory(child.pid, most.bytes, () => end("took too much memory")) : () => {};
    child.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      stop();
      // What it started and did not end.
      if (process.platform !== "win32") killTree(child);
      const lines = out.split("\n");
      // It never ran, so this says nothing about the file.
      if (lines[0] !== "ready") return fail(new Error(`the converter did not start: ${errors}`));
      const result = lines.find((line) => line.startsWith("result "))?.slice(7);
      let said = null;
      try {
        if (!ended && result) said = JSON.parse(result);
      } catch {
        return fail(new Error("the answer of the converter was cut off"));
      }
      if (said?.made) return done(said.made);
      if (said?.fault) return fail(new Error(said.fault));
      if (!said) console.error("converter", ended ?? `stopped with ${code}`);
      fail(new Unconvertible(said?.refused ?? "unreadable"));
    });
  });
}

/** A folder for what the converter writes, always removed. */
async function inFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "marketplace-convert-"));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** The pixels of a HEIC photo, as sharp reads them. */
export function decodeHeic(input: string): Promise<Picture & { data: Buffer }> {
  return inFolder(async (out) => {
    const library = need.resolve("libheif-js/wasm-bundle");
    const { pixels, ...most } = converter.heic;
    const made = await start({ task: "heic", input, out, library, mostPixels: pixels }, most);
    return { ...(made as Picture), data: await readFile(join(out, "picture.rgba")) };
  });
}

/** Writes a 3D scan in our form to `to`. */
export function convertScan(input: string, to: string): Promise<null> {
  return inFolder(async (out) => {
    await start({ task: "scan", input, out }, converter.scan);
    await mkdir(dirname(to), { recursive: true });
    await copyFile(join(out, "made", "scan.splat"), to);
    return null;
  });
}

async function videoJob(input: string) {
  const program = converter.program();
  const file = await open(input);
  const { buffer } = await file.read(Buffer.alloc(64)).finally(() => file.close());
  const head = sourceOf(buffer);
  if (!program) throw new Error("no video converter");
  if (head !== "video/mp4" && head !== "video/quicktime" && head !== "video/webm") {
    throw new Unconvertible("not_a_video");
  }
  const format = head === "video/webm" ? ("matroska" as const) : ("mov" as const);
  return { input, program, format, bytes: converter.video.bytes, type: head };
}

/** Hands over a folder with video.mp4, small.mp4 and poster.png. */
export async function convertVideo<T>(
  input: string,
  use: (folder: string, movie: Movie & { type: string }) => Promise<T>,
): Promise<T> {
  const { type, ...job } = await videoJob(input);
  return inFolder(async (out) => {
    const { mostSeconds } = converter;
    const movie = await start(
      { ...job, task: "video", out, mostSeconds, mostPixels: converter.video.pixels },
      converter.video,
    );
    return use(out, { ...(movie as Movie), type });
  });
}

/** One picture of a video every `every` seconds, for the screening. None when files are not converted. */
export async function videoFrames(path: string, every: number): Promise<Buffer[]> {
  if (!switches.convertMedia || !converter.program()) return [];
  const { type: _, ...job } = await videoJob(path);
  return inFolder(async (out) => {
    const most = Math.ceil(converter.mostSeconds / settings.screening.videoFrameSeconds) + 1;
    await start({ ...job, task: "frames", out, every, most }, converter.video);
    const names = (await readdir(out)).sort();
    return Promise.all(names.map((name) => readFile(join(out, name))));
  });
}
