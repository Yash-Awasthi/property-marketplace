import { type ChildProcess, fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, openSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { type AddressInfo, createServer, type Server } from "node:net";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";

const server = resolve(import.meta.dirname, "../../server");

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
  }
  return stop;
}

/** Changes the database behind the site, for what no page can bring about. */
export async function query(text: string, values: unknown[]) {
  const { Client } = createRequire(resolve(server, "package.json"))("pg");
  const client = new Client({ connectionString: process.env.E2E_DATABASE });
  await client.connect();
  try {
    return (await client.query(text, values)).rows;
  } finally {
    await client.end();
  }
}

/** A full run asks for more codes than one address may in an hour. */
export const forgetAddress = () => query("delete from rate_limit where bucket like 'code:from:%'", []);

/** The payment company is not part of these tests: the advert is as if it was paid. */
export const allowAdverts = (on: boolean) =>
  query("update product_setting set enabled = $1 where name in ('advertising', 'advert_banner')", [on]);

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

/** As if the person had removed them all somewhere else. */
export async function dropPasskeys(page: Page) {
  const { id } = await (await page.request.get("/v1/me")).json();
  await query("delete from passkey where account_id = $1", [id]);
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
