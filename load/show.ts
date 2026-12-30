/**
 * Opens a filled database with the website, to look at. Without the worker, which would hide listings
 * that nobody confirmed for two weeks, so it looks the same on every day.
 * node load/show.ts <folder>   after: pnpm build
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startLocal } from "../apps/server/src/local-postgres.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const folder = process.argv[2] && resolve(process.argv[2]);
if (!folder || !existsSync(join(folder, "pg"))) throw new Error("Name the folder that load/million.ts filled");
if (!existsSync(join(root, "apps/web/dist"))) throw new Error("Build the website first: pnpm build");

const [database, api, web] = [55434, 4330, 4331];
const { server, apiUrl, workerUrl } = await startLocal(join(folder, "pg"), database, true);
const env = {
  ...process.env,
  NODE_ENV: "development",
  DATABASE_URL: apiUrl,
  WORKER_DATABASE_URL: workerUrl,
  FILES_DIR: join(folder, "files"),
  SITE_URL: `http://localhost:${web}`,
  API_URL: `http://127.0.0.1:${api}`,
  SITE_NAME: process.env.SITE_NAME ?? "Naksha",
  STAFF_PASSKEY: "off",
  DEV_INBOX: "on",
};
const children: ChildProcess[] = [];
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  await server.stop();
  process.exit(code);
}
for (const [name, file, cwd, port] of [
  ["api", "src/api.ts", "apps/server", api],
  ["website", "start.mjs", "apps/web", web],
] as const) {
  const child = spawn(process.execPath, [file], {
    cwd: join(root, cwd),
    env: { ...env, PORT: String(port) },
    stdio: "inherit",
  });
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`${name} stopped (${code})`);
    void stop(1);
  });
  children.push(child);
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
console.log(`Open http://localhost:${web}/en/search?intent=buy. Ctrl+C ends it.`);
