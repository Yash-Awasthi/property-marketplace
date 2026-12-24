import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const MOST_PAGES = 50;
const home = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const folder = (name: string) => `${join(home, name).replaceAll("\\", "/")}/`;

async function withPdf<T>(data: Buffer, work: (pdf: import("pdfjs-dist").PDFDocumentProxy) => Promise<T>): Promise<T> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(data),
    standardFontDataUrl: folder("standard_fonts"),
    cMapUrl: folder("cmaps"),
    wasmUrl: folder("wasm"),
    maxImageSize: 40_000_000,
    verbosity: 0,
  });
  try {
    return await work(await task.promise);
  } finally {
    await task.destroy();
  }
}

export const pageCount = (data: Buffer) => withPdf(data, async (pdf) => Math.min(pdf.numPages, MOST_PAGES));

/** A PNG of one page, so a reviewer never opens the file itself. Nothing if there is no such page. */
export const pagePicture = (data: Buffer, number: number) =>
  withPdf(data, async (pdf) => {
    if (number > Math.min(pdf.numPages, MOST_PAGES)) return null;
    const page = await pdf.getPage(number);
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1400 / width, 2000 / height, 3) });
    // The factory of pdfjs makes a canvas of @napi-rs/canvas, which it brings along.
    type Canvas = NonNullable<Parameters<typeof page.render>[0]["canvas"]> & { toBuffer(type: string): Buffer };
    const factory = pdf.canvasFactory as { create(width: number, height: number): { canvas: Canvas } };
    const { canvas } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas, viewport }).promise;
    return canvas.toBuffer("image/png");
  });
