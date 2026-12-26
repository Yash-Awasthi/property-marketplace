import start from "@astrojs/react/client.js";
import { createElement, useEffect } from "react";

type Run = ReturnType<typeof start>;

/** Starts a part of a page as Astro does, and marks it once it runs, for early.ts. */
export default function startPart(island: HTMLElement): Run {
  const run = start(island);
  return (Part, props, slots, how) => {
    function Marked(given: Record<string, unknown>) {
      useEffect(() => {
        island.dataset.runs = "";
      }, []);
      return createElement(Part, given);
    }
    return run(Marked, props, slots, how);
  };
}
