/**
 * The last step of every page. What it needs at once travels inside it or is named at its top, what the browser
 * holds already stays out, and a page that has not changed is not sent again.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";

const press = promisify(brotliCompress);
const FOLDER = join(process.cwd(), "dist/client/_astro");
const PARTS = join(process.cwd(), "dist/parts.json");

/** Written by the build (astro.config.mjs): what each script file asks for, and in which file a source lies. */
export interface PartsList {
  needs: Record<string, string[]>;
  source: Record<string, string>;
}
let list: PartsList | undefined;
function parts(): PartsList {
  try {
    list ??= JSON.parse(readFileSync(PARTS, "utf8")) as PartsList;
  } catch {
    list = { needs: {}, source: {} };
  }
  return list;
}

const styles = new Map<string, { text: string; hash: string } | null>();
function styleOf(file: string) {
  let found = styles.get(file);
  if (found === undefined) {
    try {
      const text = readFileSync(join(FOLDER, file), "utf8").trim();
      found = { text, hash: `'sha256-${createHash("sha256").update(text).digest("base64")}'` };
    } catch {
      found = null;
    }
    styles.set(file, found);
  }
  return found;
}

/** These files and all that they ask for, so that the browser fetches them together and not one after the other. */
export function withNeeds(files: Iterable<string>, needs: PartsList["needs"]): string[] {
  const all = new Set(files);
  for (const file of all) for (const next of needs[file] ?? []) all.add(next);
  return [...all];
}

/** The script files a page runs as soon as it is there, and those of parts that wait for a sign of use. */
function scriptsOf(html: string) {
  const now = [...html.matchAll(/<script type="module" src="\/_astro\/([^"]+)"/g)].map(([, file]) => file!);
  const waiting: string[] = [];
  for (const [tag, how] of html.matchAll(/<astro-island [^>]*?client="(\w+)"[^>]*>/g)) {
    const files = [...tag.matchAll(/(?:component|renderer)-url="\/_astro\/([^"]+)"/g)].map(([, file]) => file!);
    (/load|only/.test(how!) ? now : waiting).push(...files);
  }
  return { now, waiting };
}

/** The styles a browser says it holds. The service worker (public/sw.js) names them. */
export const HELD = "x-styles";

export interface Sent {
  html: string;
  /** Allowed in the page policy beside those of the build. */
  hashes: string[];
}

/**
 * `more` names source files of parts that the page is going to ask for by itself, `later` those of a large part
 * further down, such as a map. src/next-page.ts gets these, and what they start with, for a reader who goes on.
 */
export function complete(html: string, held: string, more: string[] = [], later: string[] = []): Sent {
  const { needs, source } = parts();
  const hashes: string[] = [];
  const has = new Set(held.split(" "));
  let sent = html.replace(/<link rel="stylesheet" href="\/_astro\/([^"]+\.css)"[^>]*>/g, (link, file: string) => {
    const style = has.has(file) ? null : styleOf(file);
    if (!style) return link;
    hashes.push(style.hash);
    return `<style data-file="${file}">${style.text}</style>`;
  });
  const { now, waiting } = scriptsOf(html);
  const filesOf = (names: string[]) => names.flatMap((name) => source[name] ?? []);
  const early = withNeeds([...now, ...filesOf(more)], needs);
  const tags = early
    .filter((file) => !html.includes(`<script type="module" src="/_astro/${file}"`))
    .map((file) => `<link rel="modulepreload" href="/_astro/${file}">`);
  const rest = withNeeds(later.length ? [...waiting, ...filesOf(later)] : [], needs).filter(
    (file) => !early.includes(file),
  );
  if (rest.length) tags.push(`<meta name="later" content="${rest.join(" ")}">`);
  // At the end, because at the top they would share the line with the page itself.
  const end = sent.lastIndexOf("</body>");
  if (tags.length && end > 0) sent = sent.slice(0, end) + tags.join("") + sent.slice(end);
  return { html: sent, hashes };
}

/** The same for a page whether its styles lie in it or not. */
export const nameOf = (html: string) => `W/"${createHash("sha256").update(html).digest("base64url").slice(0, 22)}"`;

export const pressed = (html: string) =>
  press(html, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 5,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      [constants.BROTLI_PARAM_SIZE_HINT]: Buffer.byteLength(html),
    },
  });
