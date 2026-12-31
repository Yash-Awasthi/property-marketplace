import { existsSync } from "node:fs";
import { join } from "node:path";

/** The address under which apps/web/start.mjs gives out the files of .data/map. */
export const LOCAL_MAP = "/offline-map";

/** What the website is built with for a demonstration: all of India if it is there, or else Chhattisgarh, fetched once. */
export function demoMap(folder: string, get: (name: string) => boolean, given: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (given.MAP_SUPPLIER && given.MAP_KEY) return {};
  const name = existsSync(join(folder, "india.pmtiles")) ? "india" : "chhattisgarh";
  if (get(name)) return { MAP_SUPPLIER: "own", MAP_KEY: LOCAL_MAP };
  console.warn("No map could be loaded, so a plain grid stands in for it. Run `pnpm demo` again with a connection.");
  return { MAP_SUPPLIER: "", MAP_KEY: "" };
}
