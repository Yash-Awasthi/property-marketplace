/**
 * Draws one page of a paper in a process of its own, with limits on time and memory, so a bad file
 * that a reviewer opens cannot stop the program that answers everybody. The process gets no secrets.
 */
import { fork } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { settings } from "./settings.ts";

export const MOST_PAGES = 50;
const { drawSeconds, drawAtOnce } = settings.documents;

interface Ask {
  data: Buffer;
  number: number;
}

let drawing = 0;
const waiting: (() => void)[] = [];

/** A PNG of one page, so a reviewer never opens the file itself. Nothing if there is none or it cannot be drawn. */
export async function pagePicture(data: Buffer, number: number, limitMs = drawSeconds * 1000): Promise<Buffer | null> {
  if (number > MOST_PAGES) return null;
  while (drawing >= drawAtOnce) await new Promise<void>((done) => waiting.push(done));
  drawing++;
  try {
    return await inProcess({ data, number }, limitMs);
  } finally {
    drawing--;
    waiting.shift()?.();
  }
}

function inProcess(ask: Ask, limitMs: number): Promise<Buffer | null> {
  return new Promise((done, fail) => {
    const child = fork(fileURLToPath(import.meta.url), [], {
      execArgv: ["--max-old-space-size=512"],
      env: { SystemRoot: process.env.SystemRoot },
      serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      timeout: limitMs,
      killSignal: "SIGKILL",
    });
    let picture: Buffer | null = null;
    child.on("message", (message) => {
      picture = message as Buffer | null;
    });
    child.on("error", fail);
    child.on("close", () => done(picture));
    child.send(ask);
  });
}

const home = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const folder = (name: string) => `${join(home, name).replaceAll("\\", "/")}/`;

async function draw({ data, number }: Ask): Promise<Buffer | null> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(data),
    standardFontDataUrl: folder("standard_fonts"),
    cMapUrl: folder("cmaps"),
    wasmUrl: folder("wasm"),
    maxImageSize: 40_000_000,
    verbosity: 0,
  });
  const pdf = await task.promise;
  if (number > pdf.numPages) return null;
  const page = await pdf.getPage(number);
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(1400 / width, 2000 / height, 3) });
  // The factory of pdfjs makes a canvas of @napi-rs/canvas, which it brings along.
  type Canvas = NonNullable<Parameters<typeof page.render>[0]["canvas"]> & { toBuffer(type: string): Buffer };
  const factory = pdf.canvasFactory as { create(width: number, height: number): { canvas: Canvas } };
  const { canvas } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas, viewport }).promise;
  return canvas.toBuffer("image/png");
}

if (import.meta.main && process.send) {
  process.once("message", async (ask: Ask) => {
    const picture = await draw(ask).catch(() => null);
    process.send!(picture, () => process.exit(0));
  });
}
