import { createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

const NAME = /^[a-z]+-(\d{4}-\d{2}-\d{2})\.log$/;
const today = () => new Date().toISOString().slice(0, 10);

/** What must not stand in a log: tokens in links, what was searched for, email addresses and numbers. */
const PRIVATE: [RegExp, string][] = [
  [/(\/(?:shared-visits|stop-change)\/)[^\s/?#"']+/g, "$1[token]"],
  [/(\/[^\s?#"']*)[?#][^\s"']*/g, "$1"],
  [/[^\s"'<>()=,;:/]+(?:@|%40)[^\s"'<>()=,;:/]+\.[A-Za-z]{2,}/g, "[email]"],
  // Mobile and Aadhaar numbers. Parts of an id stand after a hyphen and stay.
  [
    /(?<![\w-])(?:(?:\+|%2B)\d{10,14}|(?:91[ -]?)?[6-9]\d{4}[ -]?\d{5}|\d{4}[ -]?\d{4}[ -]?\d{4})(?![\w-])/g,
    "[number]",
  ],
];

export const scrub = (text: string) => PRIVATE.reduce((said, [found, put]) => said.replace(found, put), text);

interface SafeError {
  type: string;
  message: string;
  stack: string;
  [field: string]: unknown;
}

/**
 * An error without the values it carries. The database puts them in `detail`, `where` and in quoted
 * parts of the message, a mail library in the addresses it refused. Only the fields named here stay.
 */
export function safeError(error: unknown, depth = 0): SafeError {
  if (!(error instanceof Error)) return { type: typeof error, message: scrub(String(error)), stack: "" };
  const from = error as Error & Record<string, unknown> & { errors?: unknown[] };
  // Data errors of the database and of JSON quote the value they could not read.
  const quotes = error instanceof SyntaxError || String(from.code).startsWith("22");
  const message = scrub(quotes ? error.message.replace(/"[^"]*"|'[^']*'/g, "[value]") : error.message);
  // The head of a stack repeats the message, so only the places are kept.
  const frames = error.stack?.split("\n").filter((line) => /^\s+at /.test(line)) ?? [];
  const safe: SafeError = { type: error.name, message, stack: scrub(frames.join("\n")) };
  for (const field of ["code", "table", "column", "constraint", "routine", "statusCode"]) {
    if (from[field] !== undefined) safe[field] = from[field];
  }
  if (depth < 3) {
    if (from.cause) safe.cause = safeError(from.cause, depth + 1);
    if (Array.isArray(from.errors)) safe.errors = from.errors.map((one) => safeError(one, depth + 1));
  }
  return safe;
}

/** What the request log keeps of a request and of an error. */
export const serializers = {
  req: ({ method, url, ip }: { method?: string; url?: string; ip?: string }) => ({
    method,
    url: url && scrub(url.split("?")[0]!),
    ip,
  }),
  err: safeError,
};

// The workers write to the journal with the console, and print whole errors there.
for (const name of ["error", "warn"] as const) {
  const write = console[name].bind(console);
  console[name] = (...parts: unknown[]) =>
    write(
      ...parts.map((part) => {
        if (part instanceof Error) return JSON.stringify(safeError(part));
        return typeof part === "string" ? scrub(part) : part;
      }),
    );
}

/** Writes each line to the screen and to one file a day. */
export function dailyLog(folder: string, name: string) {
  mkdirSync(folder, { recursive: true });
  let day = "";
  let file: WriteStream | undefined;
  return {
    write(line: string) {
      process.stdout.write(line);
      if (day !== today()) {
        file?.end();
        day = today();
        file = createWriteStream(join(folder, `${name}-${day}.log`), { flags: "a", mode: 0o600 });
        // A full disk must not stop the site. The screen still has the line.
        file.on("error", (error) => process.stderr.write(`log file: ${error.message}\n`));
      }
      file!.write(line);
    },
    close: () => new Promise<void>((done) => (file ? file.end(() => done()) : done())),
  };
}

export async function deleteOldLogs(folder: string, days: number): Promise<number> {
  const limit = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const old = (await readdir(folder)).filter((name) => (NAME.exec(name)?.[1] ?? limit) < limit);
  for (const name of old) await rm(join(folder, name), { force: true });
  return old.length;
}
