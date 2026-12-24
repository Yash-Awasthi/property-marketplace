import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createWorker, type Worker } from "tesseract.js";
import { textProblems } from "./words.ts";

const require = createRequire(import.meta.url);
let reader: Promise<Worker> | undefined;

/** Loads once, from the installed package, so no picture or request leaves this computer. */
const start = () =>
  createWorker("eng", 1, {
    langPath: join(dirname(require.resolve("@tesseract.js-data/eng/package.json")), "4.0.0_best_int"),
    cacheMethod: "none",
    gzip: true,
  });

/** True when a phone number, email or web address can be read in the picture. */
export async function numbersIn(picture: Buffer): Promise<boolean> {
  reader ??= start();
  const { data } = await (await reader).recognize(picture);
  return data.confidence > 40 && textProblems(data.text).includes("contact_details");
}

export async function stopReading(): Promise<void> {
  await (await reader)?.terminate();
  reader = undefined;
}
