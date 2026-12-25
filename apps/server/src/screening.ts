/**
 * Looks at pictures and videos for nakedness and shocking content before they are public, if `pictureCheck` is on.
 * Then a file that was not looked at is never clear: it waits for a person.
 */
import { basename } from "node:path";
import { videoFrames } from "./convert.ts";
import { env } from "./env.ts";
import { move, remove } from "./files.ts";
import { settings, switches } from "./settings.ts";

export type Verdict = "waiting" | "clear" | "doubtful" | "bad";

/** Below the first a picture passes, from the second it is refused, between them a person looks. */
const DOUBTFUL = 0.2;
const BAD = 0.85;

interface Screener {
  /** A local model: 0 is a harmless picture, 1 is surely naked or shocking. */
  picture: ((picture: Buffer) => Promise<number>) | null;
  /** One frame of a video every `seconds`. */
  frames: ((path: string, seconds: number) => Promise<Buffer[]>) | null;
}

export const screener: Screener = {
  // No model is installed yet, so with the check on a real server sends every file to a person.
  picture: env.NODE_ENV === "production" ? null : async () => 0,
  frames: videoFrames,
};

export async function screenPictures(pictures: Buffer[]): Promise<Verdict> {
  if (switches.peopleLookFirst) return "waiting";
  if (!switches.pictureCheck) return "clear";
  const model = screener.picture;
  if (!model || !pictures.length) return "waiting";
  let worst = 0;
  for (const picture of pictures) {
    const value = await model(picture).catch((error) => {
      console.error("screening", (error as Error).message);
      return null;
    });
    if (value === null) return "waiting";
    // A value that is no number is a doubt.
    worst = Math.max(worst, value >= 0 ? value : DOUBTFUL);
  }
  return worst >= BAD ? "bad" : worst >= DOUBTFUL ? "doubtful" : "clear";
}

export async function screenVideo(path: string): Promise<Verdict> {
  // Without a model the pictures would only be thrown away.
  if (switches.peopleLookFirst || !switches.pictureCheck || !screener.picture) return screenPictures([]);
  const frames = await screener.frames?.(path, settings.screening.videoFrameSeconds).catch((error) => {
    console.error("screening", (error as Error).message);
    return null;
  });
  return screenPictures(frames ?? []);
}

/** Moves the files of a picture that waited to the public folder. */
export async function showFiles(mediaId: string, addresses: string[]): Promise<void> {
  for (const address of addresses) {
    await move(`hidden/${mediaId}/${basename(address)}`, `public/${mediaId}/${basename(address)}`);
  }
  await remove(`hidden/${mediaId}`);
}
