import start from "@astrojs/react/client.js";
import { createElement, useLayoutEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";

type Run = ReturnType<typeof start>;

/** Starts a part of a page as Astro does, and says when it runs, for early.ts. */
export default function startPart(island: HTMLElement): Run {
  const run = start(island);
  return async (Part, props, slots, how) => {
    // A part may have a part of its own to wait for. When that does not come, it says so itself.
    await (Part as { ready?: (props: unknown) => Promise<unknown> }).ready?.(props)?.catch(() => {});
    function Marked(given: Record<string, unknown>) {
      const [, again] = useState(false);
      // React has just put its own values into the fields. What was typed goes back before the browser does
      // anything else, but after the first effects of the part, which may set those values too.
      useLayoutEffect(
        () =>
          queueMicrotask(() => {
            // A new round makes React finish the effects of the first one.
            flushSync(() => again(true));
            island.dataset.runs = "";
            island.dispatchEvent(new Event("part-runs", { bubbles: true }));
          }),
        [],
      );
      return useMemo(() => createElement(Part, given), [given]);
    }
    return run(Marked, props, slots, how);
  };
}
