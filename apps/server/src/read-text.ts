import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { createWorker, PSM, type Worker } from "tesseract.js";
import { textProblems } from "./words.ts";

const require = createRequire(import.meta.url);
/** Each job has a reader of its own, so reading papers never holds up photos. */
const readers = new Map<string, Promise<Worker[]>>();

/** The folder of an installed language model, or null. */
function model(language: string): string | null {
  try {
    return join(dirname(require.resolve(`@tesseract.js-data/${language}/package.json`)), "4.0.0_best_int");
  } catch {
    return null;
  }
}

/**
 * Loads once, from the installed packages, so no picture or request leaves this computer.
 * Hindi is read when its package is installed.
 */
const start = () =>
  Promise.all(
    ["eng", "hin"].flatMap((language) => {
      const langPath = model(language);
      if (!langPath) return [];
      return [
        createWorker(language, 1, { langPath, cacheMethod: "none", gzip: true }).then(async (worker) => {
          // Cards and signs have text in separate places, not in one block.
          await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
          return worker;
        }),
      ];
    }),
  );

export interface Reading {
  text: string;
  confidence: number;
}

/** What each language model reads in the picture. */
export async function readText(picture: Buffer, job: "papers" | "photos" = "papers"): Promise<Reading[]> {
  let mine = readers.get(job);
  if (!mine) {
    mine = start();
    readers.set(job, mine);
  }
  const found: Reading[] = [];
  for (const reader of await mine) found.push((await reader.recognize(picture)).data);
  return found;
}

/**
 * Reads a card or paper however it is turned. Stops at the first turn that reads well,
 * or as soon as `enough` says so.
 */
export async function readAnyWay(picture: Buffer, enough: (text: string) => boolean): Promise<Reading> {
  const upright = await sharp(picture)
    .resize({ width: 1600, height: 1600, fit: "inside" })
    .flatten({ background: "#fff" })
    .greyscale()
    .normalise()
    .png()
    .toBuffer();
  let text = "";
  let confidence = 0;
  for (const turn of [0, 90, 270, 180]) {
    const shown = turn ? await sharp(upright).rotate(turn).png().toBuffer() : upright;
    for (const reading of await readText(shown)) {
      text += `${reading.text}\n`;
      confidence = Math.max(confidence, reading.confidence);
    }
    if (confidence >= 70 || enough(text)) break;
  }
  return { text, confidence };
}

const digits = (text: string) => text.replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x966));

export const showsContact = (readings: Reading[]) =>
  readings.some(({ text, confidence }) => confidence > 40 && textProblems(digits(text)).includes("contact_details"));

/** True when a phone number, email or web address can be read in the picture. */
export const numbersIn = async (picture: Buffer): Promise<boolean> => showsContact(await readText(picture));

export async function stopReading(): Promise<void> {
  for (const mine of readers.values()) for (const reader of await mine) await reader.terminate();
  readers.clear();
}
