/**
 * Reads a PDF from a stranger in a process of its own, with limits on time and memory.
 * The process gets no secrets, and nothing it does can stop the worker.
 */
import { fork } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, inflateSync } from "node:zlib";

export interface Pdf {
  problem: "active_content" | "locked_file" | "too_many_pages" | "damaged" | "unreadable" | null;
  text: string;
  count: number;
  /** Pictures of the pages that have to be looked at. */
  pages: Buffer[];
  /** Some pages could be neither read as text nor turned into a picture. */
  unread: boolean;
}

const MAX_PAGES = 200;
const DRAWN = 20;
const UNPACKED = 64 * 2 ** 20;
const LIMIT_MS = 90_000;

const failed = (problem: Pdf["problem"]): Pdf => ({ problem, text: "", count: 0, pages: [], unread: true });

export function readPdf(path: string, draw: boolean, limitMs = LIMIT_MS): Promise<Pdf> {
  return new Promise((done, fail) => {
    const child = fork(fileURLToPath(import.meta.url), [path, draw ? "draw" : "read"], {
      execArgv: ["--max-old-space-size=512"],
      env: { SystemRoot: process.env.SystemRoot },
      serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      timeout: limitMs,
      killSignal: "SIGKILL",
    });
    let answer: Pdf | undefined;
    child.on("message", (message) => {
      answer = message as Pdf;
    });
    // Not starting is our fault and is tried again. Dying while reading is the file's.
    child.on("error", fail);
    child.on("close", () => done(answer ?? failed("unreadable")));
  });
}

// The structure -------------------------------------------------------------

type Value = string | number | { name: string } | { ref: number } | Value[] | Map<string, Value> | null;

const SPACE = "\0\t\n\f\r ";
const ENDS = `${SPACE}()<>[]{}/%`;
/** Actions that run a program, send data away or open something carried inside. */
const PROGRAMS = new Set([
  "JavaScript",
  "Launch",
  "ImportData",
  "SubmitForm",
  "Rendition",
  "RichMediaExecute",
  "GoToE",
]);
const CARRIERS = ["JS", "JavaScript", "EF", "EmbeddedFiles"];

const nameOf = (value: Value | undefined) =>
  value && typeof value === "object" && "name" in value ? value.name : undefined;

interface Found {
  bad: boolean;
  encrypted: boolean;
  packed: boolean;
  broken: boolean;
  catalog: boolean;
  objects: Map<number, Value>;
  /** What happens when the file is opened, judged once every object is known. */
  starts: Value[];
}

class Reader {
  at = 0;
  readonly text: string;
  readonly found: Found;
  constructor(text: string, found: Found) {
    this.text = text;
    this.found = found;
  }

  /** The next word, mark or name. Strings are passed over, so their words are never judged. */
  next(): string | null {
    const { text } = this;
    for (;;) {
      while (this.at < text.length && SPACE.includes(text[this.at]!)) this.at++;
      if (text[this.at] !== "%") break;
      while (this.at < text.length && text[this.at] !== "\n" && text[this.at] !== "\r") this.at++;
    }
    const start = this.at;
    const first = text[this.at++];
    if (first === undefined) return null;
    if (first === "(") {
      for (let depth = 1; depth && this.at < text.length; this.at++) {
        if (text[this.at] === "\\") this.at++;
        else if (text[this.at] === "(") depth++;
        else if (text[this.at] === ")") depth--;
      }
      return "()";
    }
    if (first === "<" || first === ">") {
      if (text[this.at] === first) {
        this.at++;
        return first + first;
      }
      if (first === "<") {
        const end = text.indexOf(">", this.at);
        this.at = end < 0 ? text.length : end + 1;
      }
      return "()";
    }
    if ("[]{}".includes(first)) return first;
    while (this.at < text.length && !ENDS.includes(text[this.at]!)) this.at++;
    return text.slice(start, this.at);
  }

  value(token = this.next(), depth = 0): Value {
    if (token === null || depth > 100) return null;
    if (token === "<<") return this.dictionary(depth);
    if (token === "[") {
      const list: Value[] = [];
      for (let item = this.next(); item !== null && item !== "]" && item !== ">>"; item = this.next()) {
        list.push(this.value(item, depth + 1));
      }
      return list;
    }
    if (token[0] === "/") {
      return { name: token.slice(1).replace(/#([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number(`0x${hex}`))) };
    }
    if (!/^[+-]?[\d.]+$/.test(token)) return token;
    const back = this.at;
    if (/^\d+$/.test(token) && /^\d+$/.test(this.next() ?? "") && this.next() === "R") return { ref: Number(token) };
    this.at = back;
    return Number(token);
  }

  dictionary(depth: number): Map<string, Value> {
    const map = new Map<string, Value>();
    for (let token = this.next(); token !== null && token !== ">>"; token = this.next()) {
      if (token[0] !== "/") continue;
      const key = nameOf(this.value(token))!;
      const back = this.at;
      const next = this.next();
      if (next === ">>") {
        this.at = back;
        continue;
      }
      map.set(key, this.value(next, depth + 1));
    }
    this.judge(map);
    return map;
  }

  judge(map: Map<string, Value>) {
    const { found } = this;
    const type = nameOf(map.get("Type"));
    if (CARRIERS.some((key) => map.has(key)) || type === "EmbeddedFile") found.bad = true;
    if (nameOf(map.get("Subtype")) === "RichMedia") found.bad = true;
    const action = map.get("S");
    if (PROGRAMS.has(nameOf(action) ?? "")) found.bad = true;
    if (map.has("Encrypt")) found.encrypted = true;
    if (type === "Catalog") found.catalog = true;
    if (map.has("OpenAction")) found.starts.push(map.get("OpenAction")!);
  }

  /** Passes over the data of a stream, and reads the objects packed inside it. */
  stream(map: Map<string, Value>) {
    const back = this.at;
    if (this.next() !== "stream") {
      this.at = back;
      return;
    }
    if (this.text[this.at] === "\r") this.at++;
    if (this.text[this.at] === "\n") this.at++;
    const start = this.at;
    const length = map.get("Length");
    const told = typeof length === "number" && /^\s*endstream/.test(this.text.substr(start + length, 16));
    const found = told ? start + length : this.text.indexOf("endstream", start);
    const end = found < 0 ? this.text.length : found;
    this.at = end;
    this.next();
    if (nameOf(map.get("Type")) !== "ObjStm" && !(map.has("N") && map.has("First"))) return;
    this.found.packed = true;
    if (this.found.encrypted) return;
    const data = unpack(Buffer.from(this.text.slice(start, end), "latin1"), map);
    if (!data) {
      this.found.broken = true;
      return;
    }
    const inside = new Reader(data.toString("latin1"), this.found);
    const first = Number(map.get("First"));
    const count = Math.min(Number(map.get("N")) || 0, 100_000);
    const places = Array.from({ length: count }, () => [Number(inside.next()), Number(inside.next())] as const);
    for (const [number, offset] of places) {
      inside.at = first + offset;
      this.found.objects.set(number, inside.value());
    }
  }
}

function ascii85(data: string): Buffer {
  const bytes: number[] = [];
  let group: number[] = [];
  const push = (length: number) => {
    const value = group.reduce((sum, digit) => sum * 85 + digit, 0);
    for (let i = 0; i < length; i++) bytes.push((value / 256 ** (3 - i)) & 255);
    group = [];
  };
  for (const char of data.replace(/^\s*<~/, "").split("~>")[0]!) {
    if (char === "z" && !group.length) bytes.push(0, 0, 0, 0);
    else if (char >= "!" && char <= "u") {
      group.push(char.charCodeAt(0) - 33);
      if (group.length === 5) push(4);
    }
  }
  if (group.length > 1) {
    const length = group.length - 1;
    while (group.length < 5) group.push(84);
    push(length);
  }
  return Buffer.from(bytes);
}

function unpack(data: Buffer, map: Map<string, Value>): Buffer | null {
  const filter = map.get("Filter");
  const parameters = [map.get("DecodeParms")].flat();
  if (parameters.some((each) => each instanceof Map && Number(each.get("Predictor") ?? 1) > 1)) return null;
  try {
    for (const each of filter === undefined ? [] : [filter].flat()) {
      const name = nameOf(each);
      if (name === "FlateDecode" || name === "Fl") {
        data = inflateSync(data, { maxOutputLength: UNPACKED, finishFlush: constants.Z_SYNC_FLUSH });
      } else if (name === "ASCIIHexDecode" || name === "AHx") {
        data = Buffer.from(data.toString("latin1").split(">")[0]!.replace(/\s/g, ""), "hex");
      } else if (name === "ASCII85Decode" || name === "A85") data = ascii85(data.toString("latin1"));
      else return null;
    }
    return data;
  } catch {
    return null;
  }
}

/** Looks at every dictionary of the file, packed or not. Pictures and page content are not searched. */
export function inspect(file: Buffer): Pdf["problem"] {
  const text = file.toString("latin1");
  const found: Found = {
    bad: false,
    encrypted: false,
    packed: false,
    broken: false,
    catalog: false,
    objects: new Map(),
    starts: [],
  };
  const reader = new Reader(text, found);
  // From the start of the file to its end, then again at every object, so that junk cannot hide one.
  for (let token = reader.next(); token !== null; token = reader.next()) {
    if (token === "<<") reader.stream(reader.dictionary(0));
  }
  for (const header of text.matchAll(/(\d+)[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+obj(?![A-Za-z])/g)) {
    reader.at = header.index + header[0].length;
    const value = reader.value();
    found.objects.set(Number(header[1]), value);
    if (value instanceof Map) reader.stream(value);
  }
  const follow = (value: Value | undefined) =>
    value && typeof value === "object" && "ref" in value ? found.objects.get(value.ref) : value;
  for (const start of found.starts) {
    const action = follow(start);
    if (!(action instanceof Map)) continue;
    const kind = nameOf(follow(action.get("S")));
    if (kind && kind !== "GoTo" && kind !== "Named") found.bad = true;
  }
  if (found.bad) return "active_content";
  if (found.encrypted && found.packed) return "locked_file";
  if (found.broken || !found.catalog || !text.slice(-2048).includes("%%EOF")) return "damaged";
  return null;
}

// Text and pictures ---------------------------------------------------------

async function read(file: Buffer, draw: boolean): Promise<Pdf> {
  const problem = inspect(file);
  const result: Pdf = { problem, text: "", count: 0, pages: [], unread: false };
  if (problem === "locked_file") return result;
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const library = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  try {
    const task = getDocument({
      data: new Uint8Array(file),
      verbosity: 0,
      standardFontDataUrl: `${join(library, "standard_fonts")}/`,
      cMapUrl: `${join(library, "cmaps")}/`,
      wasmUrl: `${join(library, "wasm")}/`,
    });
    const document = await task.promise;
    result.count = document.numPages;
    if (document.numPages > MAX_PAGES) return { ...result, problem: problem ?? "too_many_pages" };
    if ((await document.getAttachments()) || (await document.getJSActions())) result.problem = "active_content";
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      const text = items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
      result.text += `${text}\n`;
      // A card is small, so all its pages are drawn. Of a long paper only the scanned pages are.
      if (document.numPages > 4 && text.trim().length >= 50) continue;
      if (!draw || result.pages.length >= DRAWN) {
        result.unread ||= text.trim().length < 50;
        continue;
      }
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 2000 / Math.max(size.width, size.height) });
      const factory = document.canvasFactory as {
        create(width: number, height: number): { canvas: { toBuffer(type: "image/png"): Buffer }; context: object };
      };
      const { canvas, context } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvas: canvas as never, canvasContext: context as never, viewport }).promise;
      result.pages.push(canvas.toBuffer("image/png"));
    }
  } catch (error) {
    if ((error as Error).name === "PasswordException") return { ...result, problem: problem ?? "locked_file" };
    // The structure was judged above. What cannot be drawn is left to a person.
    result.unread = true;
  }
  return result;
}

if (import.meta.main && process.send) {
  const [path = "", mode] = process.argv.slice(2);
  const result = await read(await readFile(path), mode === "draw");
  process.send(result, () => process.exit(0));
}
