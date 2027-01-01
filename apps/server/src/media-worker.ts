/**
 * Converts one file and ends. It runs without our settings, may read that file and write one folder
 * (convert.ts), and whatever goes wrong here costs only this file.
 * It prints "ready" once it runs, and at the end one line with what came of the file.
 */
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { bareEnv, watchMemory } from "./media-watch.ts";
import { cleanScan } from "./scan-file.ts";

export type Job = { input: string; out: string } & (
  | { task: "heic"; library: string; mostPixels: number }
  | { task: "scan" }
  | ({ task: "video"; mostSeconds: number; mostPixels: number } & Video)
  | ({ task: "frames"; every: number; most: number } & Video)
);
interface Video {
  /** The converter and its first arguments. */
  program: string[];
  /** Named, so that a file cannot choose a reader that opens other files or addresses. */
  format: "mov" | "matroska";
  bytes: number;
}

export interface Picture {
  width: number;
  height: number;
}
export interface Movie extends Picture {
  small: Picture;
  seconds: number;
  codec: string;
}

/** A fault in the file. */
class Refused extends Error {}
/** A fault of this server: the file is tried again. */
class Fault extends Error {}

interface Libheif {
  HeifDecoder: new () => {
    decode(data: Buffer): {
      get_width(): number;
      get_height(): number;
      display(into: object, done: (result: object | null) => void): void;
    }[];
  };
}

/** Writes the first picture of a HEIC file as plain pixels, turned the right way up. */
async function heic(job: Job & { task: "heic" }): Promise<Picture> {
  const libheif = createRequire(import.meta.url)(job.library) as Libheif;
  const image = new libheif.HeifDecoder().decode(await readFile(job.input))[0];
  if (!image) throw new Refused("damaged");
  const [width, height] = [image.get_width(), image.get_height()];
  // Asked before the pixels are made, because a few bytes can claim a huge picture.
  if (!(width > 0 && height > 0) || width * height > job.mostPixels) throw new Refused("damaged");
  const data = new Uint8ClampedArray(width * height * 4);
  await new Promise<void>((done, fail) => {
    image.display({ data, width, height }, (result) => (result ? done() : fail(new Refused("damaged"))));
  });
  await writeFile(join(job.out, "picture.rgba"), data);
  return { width, height };
}

/** A 3D scan can unpack to hundreds of megabytes, so that happens here and not in the program. */
async function scan(job: Job & { task: "scan" }): Promise<object> {
  // In a folder below, because the folder itself may not be made again.
  const refused = await cleanScan(job.input, join(job.out, "made", "scan.splat")).catch((error) => {
    if (error.code === "ENOSPC") throw new Fault("no space left");
    throw error;
  });
  if (refused) throw new Refused(refused);
  return {};
}

function run(job: Video, args: string[]): Promise<{ code: number | null; log: string }> {
  const [program, ...first] = job.program;
  return new Promise((done, fail) => {
    const child = spawn(program!, [...first, "-hide_banner", "-nostdin", ...args], {
      env: bareEnv(),
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
    });
    // The start says what the file holds, the end says what went wrong.
    let [head, tail] = ["", ""];
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      if (head.length < 65_536) head += text;
      tail = (tail + text).slice(-2000);
    });
    const stop = child.pid ? watchMemory(child.pid, job.bytes, () => child.kill("SIGKILL")) : () => {};
    child.on("error", (error) => fail(new Fault(`the converter did not start: ${error.message}`)));
    child.on("close", (code) => {
      stop();
      if (tail.includes("No space left on device")) return fail(new Fault("no space left"));
      done({ code, log: `${head}\n${tail}` });
    });
  });
}

const source = (job: Video & { input: string }, mostPixels = 40_000_000) => [
  "-protocol_whitelist",
  "file",
  "-max_pixels",
  String(mostPixels),
  "-max_alloc",
  "500000000",
  "-f",
  job.format,
  "-i",
  `file:${job.input}`,
];

/** What the converter says about a file. It ends with an error, as nothing is to be written. */
async function probe(job: Video, path: string, format: string) {
  const { log } = await run(job, ["-protocol_whitelist", "file", "-f", format, "-i", `file:${path}`]);
  const described = log.slice(0, log.indexOf("At least one output") >>> 0);
  const line = described.split("\n").find((text) => /Stream #.*: Video: /.test(text) && !text.includes("attached pic"));
  const size = /, (\d+)x(\d+)/.exec(line ?? "");
  const time = /Duration: (\d+):(\d+):([\d.]+)/.exec(described);
  if (!described.includes("Input #0")) throw new Refused("damaged");
  if (!line) throw new Refused("not_a_video");
  if (!size) throw new Refused("damaged");
  return {
    width: Number(size[1]),
    height: Number(size[2]),
    codec: /Video: (\w+)/.exec(line)![1]!,
    fps: Number(/([\d.]+) fps/.exec(line)?.[1] ?? 0),
    // Some phone browsers record WebM files that do not say how long they are.
    seconds: time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : null,
  };
}

/** The short side becomes at most `side`, whichever way the phone was held. */
const fit = (side: number) =>
  `scale=w='if(gt(iw,ih),-2,trunc(min(${side},iw)/2)*2)':h='if(gt(iw,ih),trunc(min(${side},ih)/2)*2,-2)'`;

const written = (rate: number, path: string, most: number) => [
  "-map",
  "0:a:0?",
  "-t",
  String(most),
  "-c:v",
  "libx264",
  "-preset",
  "veryfast",
  "-crf",
  "23",
  "-maxrate",
  `${rate}k`,
  "-bufsize",
  `${2 * rate}k`,
  "-pix_fmt",
  "yuv420p",
  "-profile:v",
  "main",
  "-g",
  "60",
  "-c:a",
  "aac",
  "-ac",
  "2",
  "-ar",
  "48000",
  "-b:a",
  "96k",
  "-sn",
  "-dn",
  // Nothing of what the phone wrote about the place, the time or itself is carried over.
  "-map_metadata",
  "-1",
  "-map_metadata:s",
  "-1",
  "-map_chapters",
  "-1",
  "-fflags",
  "+bitexact",
  "-flags:v",
  "+bitexact",
  "-flags:a",
  "+bitexact",
  "-movflags",
  "+faststart",
  "-f",
  "mp4",
  path,
];

async function video(job: Job & { task: "video" }): Promise<Movie> {
  const sent = await probe(job, job.input, job.format);
  if (sent.width * sent.height > job.mostPixels) throw new Refused("damaged");
  if ((sent.seconds ?? 0) > job.mostSeconds) throw new Refused("too_long_video");
  // A 360 view is looked at from inside, so only a part of its width is on the screen.
  const around = sent.width === 2 * sent.height;
  const [large, small] = [join(job.out, "video.mp4"), join(job.out, "small.mp4")];
  const slower = sent.fps > 31 ? "fps=30," : "";
  const most = job.mostSeconds + 1;
  const made = await run(job, [
    "-threads",
    "2",
    ...source(job, job.mostPixels),
    "-filter_complex",
    `[0:V:0]${slower}split=2[a][b];[a]${fit(around ? 960 : 720)}[large];[b]${fit(480)}[small]`,
    "-map",
    "[large]",
    ...written(around ? 4000 : 2500, large, most),
    "-map",
    "[small]",
    ...written(1000, small, most),
  ]);
  if (made.code !== 0) throw new Refused("damaged");
  const big = await probe(job, large, "mov");
  const little = await probe(job, small, "mov");
  if (!big.seconds) throw new Refused("damaged");
  if (big.seconds > job.mostSeconds) throw new Refused("too_long_video");
  const still = await run(job, [
    "-ss",
    big.seconds > 2 ? "1" : "0",
    "-i",
    `file:${large}`,
    "-frames:v",
    "1",
    join(job.out, "poster.png"),
  ]);
  if (still.code !== 0) throw new Refused("damaged");
  return {
    width: big.width,
    height: big.height,
    small: { width: little.width, height: little.height },
    seconds: big.seconds,
    codec: sent.codec,
  };
}

/** The first picture and then one every few seconds, as files 0001.jpg and on. */
async function frames(job: Job & { task: "frames" }): Promise<object> {
  const made = await run(job, [
    ...source(job),
    "-vf",
    `fps=1/${job.every}:round=up,scale=1024:1024:force_original_aspect_ratio=decrease`,
    "-frames:v",
    String(job.most),
    "-f",
    "image2",
    join(job.out, "%04d.jpg"),
  ]);
  if (made.code !== 0) throw new Refused("damaged");
  return {};
}

if (import.meta.main) {
  process.stdout.write("ready\n");
  // The HEIC library talks on the screen, which is ours for the answer.
  console.log = console.error;
  const job = JSON.parse(process.argv[2]!) as Job;
  const work =
    job.task === "heic" ? heic(job) : job.task === "video" ? video(job) : job.task === "scan" ? scan(job) : frames(job);
  const said = await work.then(
    (made) => ({ made }),
    (error: Error) => {
      if (error instanceof Fault) return { fault: error.message };
      return { refused: error instanceof Refused ? error.message : "damaged" };
    },
  );
  process.stdout.write(`\nresult ${JSON.stringify(said)}\n`);
}
