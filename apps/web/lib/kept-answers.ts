import { forgetWho } from "./signed-in";

/**
 * What a signed-in page has heard from the API, for three minutes and only in the memory of the page, so nothing of an
 * account is written to the device. A copy is shown at once and asked for again behind it. Never used on the server,
 * where one memory serves everybody.
 */
const KEEP_MS = 3 * 60_000;
/** Younger than this it is not asked for again when another part of the page opens. */
const SURE_MS = 10_000;
const MOST = 100;
const answers = new Map<string, { at: number; value: unknown }>();

const find = (path: string) => {
  const kept = answers.get(path);
  return kept && Date.now() - kept.at < KEEP_MS ? kept : undefined;
};
export const keptAnswer = (path: string): unknown => find(path)?.value;
export const isSure = (path: string) => Date.now() - (find(path)?.at ?? 0) < SURE_MS;

/** Counts the changes. An answer that was asked for before the last one is old when it comes. */
let changes = 0;
export const changesSoFar = () => changes;

export function keepAnswer(path: string, value: unknown, asked = changes) {
  if (typeof window === "undefined" || asked !== changes) return;
  answers.delete(path);
  answers.set(path, { at: Date.now(), value });
  if (answers.size > MOST) answers.delete(answers.keys().next().value!);
}

/** Seen by nobody on a page, so nothing kept is out of date after them. */
const UNSEEN = /^\/(adverts|map-loads|page-faults|uploads)(\/|$)/;

/** After a change everything is asked for anew: here, in the header, and in the pages kept by public/sw.js. */
export function somethingChanged(path: string) {
  if (typeof window === "undefined" || UNSEEN.test(path)) return;
  changes++;
  answers.clear();
  forgetWho();
  navigator.serviceWorker?.controller?.postMessage({ forget: true });
}
