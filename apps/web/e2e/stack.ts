import { type ChildProcess, fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, openSync, readFileSync, rmdirSync, statSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { type AddressInfo, createServer, type Server } from "node:net";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";

const server = resolve(import.meta.dirname, "../../server");
const MANIFEST = resolve(import.meta.dirname, "../.next/routes-manifest.json");

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const said = (log: string) => readFileSync(log, "utf8").split("\n").slice(-60).join("\n");

/**
 * Runs the built site with its own database, API, worker and free ports. The
 * message channel lets PostgreSQL shut down properly; on Windows a killed
 * parent leaves it running.
 */
export default async function startStack() {
  return runStack();
}

/** One stack with a database and ports of its own. Leaves its address in E2E_URL and returns how to stop it. */
export async function runStack(extra: Record<string, string> = {}, logFile = "test-results/stack.log") {
  const [database, api, web] = await freePorts(3);
  const data = resolve(import.meta.dirname, "../../../.data", `e2e-${randomUUID()}`);
  const unlock = await lockBuild();
  const restoreBuild = pointBuildAt(api!);
  process.env.E2E_URL = `http://localhost:${web}`;
  process.env.E2E_DATABASE = `postgres://owner:dev-only@localhost:${database}/marketplace`;
  mkdirSync("test-results", { recursive: true });
  const log = openSync(logFile, "w");
  const child = fork("src/dev.ts", ["--built", "--fresh"], {
    cwd: server,
    execArgv: [],
    env: { ...process.env, ...extra, PORTS: `${database},${api},${web}`, DATA_DIR: data },
    stdio: ["ignore", log, log, "ipc"],
  });
  let stopping = false;
  child.on("exit", (code) => {
    if (!stopping && code) console.error(`The test stack stopped with code ${code}:\n${said(logFile)}`);
  });
  const stop = async () => {
    stopping = true;
    await end(child);
    await rm(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  try {
    await ready(child, process.env.E2E_URL, logFile);
  } catch (error) {
    await stop();
    throw error;
  } finally {
    // The website has read it by now.
    restoreBuild();
    unlock();
  }
  return stop;
}

/** Only one stack at a time may rewrite the build. A lock left by a run that died is taken over. */
async function lockBuild() {
  const lock = `${MANIFEST}.lock`;
  for (;;) {
    try {
      mkdirSync(lock);
      return () => rmdirSync(lock);
    } catch {
      const since = statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
      if (since && Date.now() - since > 90_000) rmdirSync(lock);
      else await wait(500);
    }
  }
}

async function query(text: string, values: unknown[]) {
  const { Client } = createRequire(resolve(server, "package.json"))("pg");
  const client = new Client({ connectionString: process.env.E2E_DATABASE });
  await client.connect();
  try {
    await client.query(text, values);
  } finally {
    await client.end();
  }
}

/** Moves a booked time to now, for what may only happen near it. */
export const bringForward = (offerPath: string) =>
  query("update live_video_check set scheduled_at = now() where offer_id = $1 and accepted_at is not null", [
    offerPath.split("/").at(-1),
  ]);

/** As if the person had signed in just now, however long the run took to get here. */
export async function startFreshCheck(page: Page) {
  const { id } = await (await page.request.get("/v1/me")).json();
  await query("update session set created_at = now() where account_id = $1", [id]);
}

/** Signing in counts as proof of the person for some minutes. This is the moment after them. */
export async function endFreshCheck(page: Page) {
  const { id } = await (await page.request.get("/v1/me")).json();
  await query("update session set fresh_until = null, created_at = now() - interval '1 hour' where account_id = $1", [
    id,
  ]);
}

/** All are held open together, so no two are the same. */
async function freePorts(count: number) {
  const held = await Promise.all(
    Array.from({ length: count }, () => {
      const probe = createServer();
      return new Promise<Server>((done) => probe.listen(0, "127.0.0.1", () => done(probe)));
    }),
  );
  const ports = held.map((probe) => (probe.address() as AddressInfo).port);
  await Promise.all(held.map((probe) => new Promise((done) => probe.close(done))));
  return ports;
}

/** The address of the API is written into the build, so the built site is pointed at this run's own. */
function pointBuildAt(api: number) {
  const built = readFileSync(MANIFEST, "utf8");
  const manifest = JSON.parse(built);
  const rules = Object.values(manifest.rewrites).flat() as { source: string; destination: string }[];
  const rule = rules.find((item) => item.source === "/v1/:path*");
  if (!rule) throw new Error("The build does not pass /v1 on to the API. Run pnpm build.");
  rule.destination = `http://127.0.0.1:${api}/v1/:path*`;
  writeFileSync(MANIFEST, JSON.stringify(manifest));
  return () => writeFileSync(MANIFEST, built);
}

async function ready(child: ChildProcess, site: string, log: string) {
  for (const end = Date.now() + 60_000; Date.now() < end; await wait(300)) {
    if (child.exitCode !== null) throw new Error(`The test stack stopped with code ${child.exitCode}:\n${said(log)}`);
    const reply = await fetch(`${site}/v1/features`).catch(() => null);
    if (reply?.ok) return;
  }
  throw new Error(`The test stack did not start within a minute:\n${said(log)}`);
}

async function end(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((done) => child.once("exit", done));
  if (child.connected) child.send("stop");
  // It does not listen while it is still starting.
  const late = setTimeout(() => child.kill(), 20_000);
  await gone;
  clearTimeout(late);
}
