import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as webpush from "web-push";
import { startLocal } from "./local-postgres.ts";

/** Starts the database, API, worker and website together. Everything is kept in the .data folder. */
const root = fileURLToPath(new URL("../../../", import.meta.url));
// A copy with a full market, to show to people. It has a folder of its own.
const show = process.argv.includes("--show");
const data = resolve(process.env.DATA_DIR ?? join(root, show ? ".data/demo" : ".data"));
const [dbPort, apiPort, webPort] = (process.env.PORTS ?? "55432,4320,4310").split(",").map(Number) as [
  number,
  number,
  number,
];
const built = process.argv.includes("--built");
// The server programs must be told what they are. The website's own tool decides for itself.
const given = process.env.NODE_ENV;
process.env.NODE_ENV ||= "development";
// Read only now, because it loads the settings.
const { addDemo } = await import("./demo.ts");
const { addActivity } = await import("./demo-activity.ts");
const { addMarket, freshen } = await import("./demo-market.ts");
// Only a named test copy may be thrown away.
if (process.env.DATA_DIR && process.argv.includes("--fresh")) await rm(data, { recursive: true, force: true });
await mkdir(data, { recursive: true });

const { server, ownerUrl, apiUrl, workerUrl, applied } = await startLocal(join(data, "postgres"), dbPort, true);
console.log(`Database ready on port ${dbPort}. New migrations: ${applied.join(", ") || "none"}.`);
const files = join(data, "files");
if (!process.argv.includes("--empty")) await addDemo(ownerUrl, files);
if (show) await freshen(ownerUrl);

const keyFile = join(data, "push-keys.json");
if (!existsSync(keyFile)) await writeFile(keyFile, JSON.stringify(webpush.generateVAPIDKeys()));
const keys = JSON.parse(await readFile(keyFile, "utf8")) as { publicKey: string; privateKey: string };

const env = {
  ...process.env,
  DATABASE_URL: apiUrl,
  WORKER_DATABASE_URL: workerUrl,
  PORT: String(apiPort),
  SITE_URL: `http://localhost:${webPort}`,
  SITE_NAME: process.env.SITE_NAME ?? "Naksha",
  API_URL: `http://127.0.0.1:${apiPort}`,
  // The website keeps answers only with a secret. What is shown to people should be as fast as the real site.
  ...(show && { REFRESH_SECRET: process.env.REFRESH_SECRET ?? randomBytes(32).toString("hex") }),
  FILES_DIR: files,
  // Not real. The live site does not start without a real officer.
  GRIEVANCE_OFFICER: process.env.GRIEVANCE_OFFICER ?? "Sample Officer (not a real person)",
  CARE_EMAIL: process.env.CARE_EMAIL ?? "care@example.com",
  CARE_PHONE: process.env.CARE_PHONE ?? "0000 000 000 (sample)",
  STAFF_PASSKEY: process.env.STAFF_PASSKEY ?? "off",
  DEV_INBOX: process.env.DEV_INBOX ?? "on",
  PUSH_PUBLIC_KEY: keys.publicKey,
  PUSH_PRIVATE_KEY: keys.privateKey,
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
function start(name: string, args: string[], cwd: string, own: NodeJS.ProcessEnv = env) {
  const child = spawn(process.execPath, args, { cwd, env: own, stdio: "inherit" });
  child.on("exit", (code) => {
    if (stopping) return;
    console.error(`${name} stopped (${code})`);
    void stop(1);
  });
  children.push(child);
}

const watch = built ? [] : ["--watch-preserve-output", "--watch"];
start("api", [...watch, "src/api.ts"], join(root, "apps/server"));
start("worker", [...watch, "src/worker.ts"], join(root, "apps/server"));
start(
  "website",
  built ? ["start.mjs"] : ["node_modules/astro/bin/astro.mjs", "dev", "--port", String(webPort)],
  join(root, "apps/web"),
  { ...env, NODE_ENV: given, PORT: String(webPort) },
);

// The browser tests, which name a folder of their own, begin with nobody having done anything.
if (!process.env.DATA_DIR && !process.argv.includes("--empty")) {
  void addActivity(ownerUrl, env.API_URL, env.SITE_URL).then(() => (show ? addMarket(ownerUrl, files) : undefined));
}

process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
// A test run that starts this holds a message channel. If the run ends or dies, everything here ends too.
process.on("message", () => stop());
process.on("disconnect", () => stop());
