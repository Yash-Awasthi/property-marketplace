import { createWriteStream, mkdirSync, type WriteStream } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

const NAME = /^[a-z]+-(\d{4}-\d{2}-\d{2})\.log$/;
const today = () => new Date().toISOString().slice(0, 10);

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
