import { type ChildProcess, fork } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { resolve } from "node:path";

export const PORT = 4312;
const server = resolve(import.meta.dirname, "../../server");

/**
 * Runs the built site with its own database, API and worker. The API port is
 * fixed in the build, so stop `pnpm dev` first. The message channel lets
 * PostgreSQL shut down properly; on Windows a killed parent leaves it running.
 */
export default async function startStack() {
  mkdirSync("test-results", { recursive: true });
  const log = openSync("test-results/stack.log", "w");
  const child = fork("src/dev.ts", ["--built", "--fresh"], {
    cwd: server,
    execArgv: [],
    env: { ...process.env, PORTS: `55442,4320,${PORT}`, DATA_DIR: "../../.data/e2e" },
    stdio: ["ignore", log, log, "ipc"],
  });
  await ready(child);
  return async () => {
    if (child.exitCode !== null) return;
    const gone = new Promise((done) => child.once("exit", done));
    child.send("stop");
    await gone;
  };
}

async function ready(child: ChildProcess) {
  for (const end = Date.now() + 60_000; Date.now() < end; ) {
    if (child.exitCode !== null) throw new Error(`The test stack stopped with code ${child.exitCode}`);
    const reply = await fetch(`http://localhost:${PORT}/v1/features`).catch(() => null);
    if (reply?.ok) return;
    await new Promise((done) => setTimeout(done, 300));
  }
  child.disconnect();
  throw new Error("The test stack did not start within a minute");
}
