/** Limits for the converter processes. Reads none of our settings, so the converter may load it. */
import { type ChildProcess, execFile, spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";

const windows = process.platform === "win32";
const tool = (name: string) => `${process.env.SystemRoot}\\System32\\${name}.exe`;

/** All that a converter gets of our environment: what Windows needs to start a program. */
export const bareEnv = (): NodeJS.ProcessEnv => (windows ? { SystemRoot: process.env.SystemRoot } : {});

/** The bytes a process holds in memory, or 0 when the system does not say. */
export async function memoryOf(pid: number): Promise<number> {
  if (process.platform === "linux") {
    const status = await readFile(`/proc/${pid}/status`, "utf8").catch(() => "");
    return Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0) * 1024;
  }
  const [program, args] = windows
    ? [tool("tasklist"), ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]]
    : ["/bin/ps", ["-o", "rss=", "-p", String(pid)]];
  return new Promise((done) => {
    execFile(program, args, { env: bareEnv(), windowsHide: true }, (_error, out) => {
      const last = windows ? (out.trim().split('","').at(-1) ?? "") : out;
      done(Number(last.replace(/\D/g, "")) * 1024);
    });
  });
}

/** Calls `over` once when the process holds more than `most` bytes. Returns how to stop looking. */
export function watchMemory(pid: number, most: number, over: () => void): () => void {
  let stopped = false;
  const look = async () => {
    const held = await memoryOf(pid);
    if (stopped) return;
    if (held > most) return over();
    timer = setTimeout(look, 200);
  };
  let timer = setTimeout(look, 200);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/** Ends a process and what it started. Elsewhere than on Windows it must have been started detached. */
export function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (windows) {
    if (child.exitCode === null) spawnSync(tool("taskkill"), ["/T", "/F", "/PID", String(child.pid)]);
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // Nothing of it is left.
  }
}
