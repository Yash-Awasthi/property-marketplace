import { createElement, type ReactNode } from "react";
import { prerender } from "react-dom/static";
import { Answers } from "@/components/answers";
import type { Get } from "./server-api";

/** A part can ask for something only after it has another answer. */
const ROUNDS = 3;
/** A slower answer is left to the browser, which shows that it waits. */
const LONGEST_MS = 800;
const TOO_LATE = Symbol("too late");

/**
 * What a signed-in part of a page will ask the API, asked here, next to the API, instead of over the reader's
 * connection. The part is drawn to find out, so nothing has to be listed. What is refused or slow is left out:
 * the browser then asks by itself and shows why. A request that says `x-answers: none` gets none, for browser tests
 * that stand in for the API.
 */
export async function answersFor(part: ReactNode, get: Get, request?: Request): Promise<string> {
  const answers: Record<string, unknown> = {};
  if (request?.headers.get("x-answers") === "none") return "{}";
  const asked = new Set<string>();
  const until = Date.now() + LONGEST_MS;
  for (let round = 0; round < ROUNDS && Date.now() < until; round++) {
    const missing = new Set<string>();
    try {
      const { prelude } = await prerender(createElement(Answers, { value: { answers, missing } }, part), {
        onError: () => {},
      });
      await prelude.cancel();
    } catch {
      break;
    }
    const next = [...missing].filter((path) => !asked.has(path));
    if (!next.length) break;
    await Promise.all(
      next.map(async (path) => {
        asked.add(path);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<typeof TOO_LATE>((done) => {
          timer = setTimeout(done, until - Date.now(), TOO_LATE);
        });
        const answer = await Promise.race([get(path, true).catch(() => TOO_LATE), late]);
        clearTimeout(timer);
        if (answer !== TOO_LATE) answers[path] = answer;
      }),
    );
  }
  return JSON.stringify(answers);
}
