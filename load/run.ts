// Mixed use of a filled market: reading, searching, chatting and uploading. Needs what million.ts made.
//   node load/run.ts local <folder> [settings]              starts the database, server and worker from the folder
//   node load/run.ts <address> <people.json> [settings]     asks a server that runs, for example staging
// Settings: rate=50 (visits a second), seconds=60, jump=10 (ten times the rate in the last third),
//   mix=public:70,search:25,chat:4,upload:1 and web=<address>, to read the pages of the website too.
// Visits begin at their time whether or not earlier ones have ended, as people do.
import { spawn } from "node:child_process";
import { appendFile, readFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { startLocal } from "../apps/server/src/local-postgres.ts";
import { chat } from "./chat.ts";
import { read } from "./public.ts";
import { search } from "./search.ts";
import { upload } from "./upload.ts";

export interface People {
  buyers: { token: string; conversation: string }[];
  sellers: { token: string; offer: string }[];
  properties: string[];
  places: { id: string; name: string; latitude: number; longitude: number }[];
}
export interface Ask {
  /** Counts under this name. Answers with the status and the body. */
  (
    name: string,
    method: string,
    path: string,
    more?: { token?: string; body?: unknown; headers?: Record<string, string> },
  ): Promise<{ status: number; body: string }>;
  web: boolean;
  /** Notes a time that is not one request, in milliseconds. */
  took: (name: string, milliseconds: number) => void;
}
export const any = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)] as T;

const KINDS = { public: read, search, chat, upload };
/** Highest 95th percentile in milliseconds, from section 3.8 of the plan. */
const TARGET = { other: 300, search: 500, "photo ready": 120_000 };
const MOST_OPEN = 5000;

const [first, second, ...rest] = process.argv.slice(2);
if (!first || !second) throw new Error("say where: local <folder>, or <address> <people.json>");
const settings = new Map(rest.map((text) => text.split("=") as [string, string]));
const rate = Number(settings.get("rate") ?? 50);
const seconds = Number(settings.get("seconds") ?? 60);
const jump = Number(settings.get("jump") ?? 1);
const mix = (settings.get("mix") ?? "public:70,search:25,chat:4,upload:1").split(",").map((part) => {
  const [kind, share] = part.split(":") as [keyof typeof KINDS, string];
  if (!KINDS[kind]) throw new Error(`no kind called ${kind}`);
  return { kind, share: Number(share) };
});
const web = settings.get("web");

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });

const local = first === "local";
let address = first;
let stop = async () => {};
let slowest = async () => {};
if (local) {
  const folder = resolve(second);
  const conf = join(folder, "pg", "postgresql.conf");
  if (!(await readFile(conf, "utf8")).includes("# load/run.ts")) {
    await appendFile(
      conf,
      "\n# load/run.ts\nshared_preload_libraries = 'pg_stat_statements'\nshared_buffers = '2GB'\n",
    );
  }
  const database = await startLocal(join(folder, "pg"), await freePort(), true);
  const pg = createRequire(new URL("../apps/server/package.json", import.meta.url))("pg");
  const owner = new pg.Client({ connectionString: database.ownerUrl });
  await owner.connect();
  await owner.query("create extension if not exists pg_stat_statements");
  await owner.query("select pg_stat_statements_reset()");
  const port = await freePort();
  address = `http://127.0.0.1:${port}`;
  const programs = ["api.ts", "worker.ts"].map((program) =>
    spawn(process.execPath, [`apps/server/src/${program}`], {
      cwd: new URL("..", import.meta.url),
      env: {
        ...process.env,
        NODE_ENV: "test",
        DATABASE_URL: database.apiUrl,
        WORKER_DATABASE_URL: database.workerUrl,
        FILES_DIR: join(folder, "files"),
        SITE_URL: address,
        HOST: "127.0.0.1",
        PORT: String(port),
      },
      stdio: ["ignore", "ignore", "inherit"],
    }),
  );
  stop = async () => {
    for (const program of programs) program.kill();
    await owner.end();
    await database.server.stop();
  };
  slowest = async () => {
    const { rows } = await owner.query(
      `select calls::int, round(mean_exec_time::numeric, 1) as mean, round(max_exec_time::numeric, 1) as most,
         round(total_exec_time::numeric / 1000, 1) as "totalSeconds", left(regexp_replace(query, '\\s+', ' ', 'g'), 150) as query
       from pg_stat_statements order by total_exec_time desc limit 8`,
    );
    console.log("\nQueries that took the most time (ms for each call)");
    for (const row of rows)
      console.log(`${row.calls} x ${row.mean}, most ${row.most}, ${row.totalSeconds} s: ${row.query}`);
  };
}

const data = JSON.parse(await readFile(local ? join(resolve(second), "people.json") : second, "utf8")) as People;
const times = new Map<string, number[]>();
const refused = new Map<string, number>();
const note = (name: string, ms: number) => {
  const list = times.get(name);
  if (list) list.push(ms);
  else times.set(name, [ms]);
};
const bad = (name: string, why: string | number) =>
  refused.set(`${name}: ${why}`, (refused.get(`${name}: ${why}`) ?? 0) + 1);

const agents = { "http:": new http.Agent({ keepAlive: true }), "https:": new https.Agent({ keepAlive: true }) };
let visitor = 0;

/** One visit comes from one address. Every address of 127/8 is this computer, and one may ask only so much. */
function asker(): Ask {
  const from = visitor++ % 4000;
  const localAddress = `127.0.${1 + Math.floor(from / 250)}.${1 + (from % 250)}`;
  const ask: Ask = (name, method, path, { token, body, headers } = {}) =>
    new Promise((done) => {
      const url = new URL(path, name.startsWith("page ") ? web : address);
      const raw = Buffer.isBuffer(body) ? body : body === undefined ? undefined : JSON.stringify(body);
      const begun = performance.now();
      const failed = (error: NodeJS.ErrnoException) => {
        bad(name, error.code ?? error.message);
        done({ status: 0, body: "" });
      };
      const request = (url.protocol === "https:" ? https : http).request(
        url,
        {
          method,
          agent: agents[url.protocol as "http:"],
          timeout: 30_000,
          ...(url.hostname === "127.0.0.1" && { localAddress }),
          headers: {
            origin: address,
            ...(token && { cookie: `session=${token}` }),
            ...(raw && {
              "content-type": Buffer.isBuffer(raw) ? "application/octet-stream" : "application/json",
              "content-length": Buffer.byteLength(raw),
            }),
            ...headers,
          },
        },
        (answer) => {
          const parts: Buffer[] = [];
          answer.on("data", (part) => parts.push(part));
          answer.on("error", failed);
          answer.on("end", () => {
            note(name, performance.now() - begun);
            const status = answer.statusCode ?? 0;
            if (status >= 400) bad(name, status);
            done({ status, body: Buffer.concat(parts).toString() });
          });
        },
      );
      request.on("timeout", () => request.destroy(new Error("no answer in 30 s")));
      request.on("error", failed);
      request.end(raw);
    });
  ask.web = !!web;
  ask.took = note;
  return ask;
}

const shares = mix.reduce((sum, part) => sum + part.share, 0);
const pick = () => {
  let left = Math.random() * shares;
  for (const { kind, share } of mix) {
    left -= share;
    if (left < 0) return KINDS[kind];
  }
  return KINDS.public;
};

/** Prints the times and says whether every target was met. */
function report(): boolean {
  let good = true;
  let asked = 0;
  console.log("\nrequest                      count     50th     95th     99th    worst");
  for (const [name, list] of [...times].sort(([a], [b]) => a.localeCompare(b))) {
    list.sort((a, b) => a - b);
    const at = (part: number) => list[Math.floor((list.length - 1) * part)] as number;
    const target = TARGET[name as "search"] ?? (name.startsWith("search") ? TARGET.search : TARGET.other);
    const met = at(0.95) <= target;
    if (!met) good = false;
    if (name !== "photo ready") asked += list.length;
    const cells = [list.length, ...[0.5, 0.95, 0.99, 1].map((part) => at(part).toFixed(0))];
    console.log(
      name.padEnd(25) + cells.map((cell) => String(cell).padStart(9)).join("") + (met ? "" : `  above ${target} ms`),
    );
  }
  const failures = [...refused.values()].reduce((sum, count) => sum + count, 0);
  for (const [what, count] of refused) console.log(`refused or failed, ${what}: ${count}`);
  console.log(`${asked} requests, ${failures} refused or failed`);
  return good && failures <= asked / 1000;
}

try {
  for (let tries = 0; ; tries++) {
    const answer = await fetch(new URL("/v1/states", address)).catch(() => null);
    if (answer?.ok) break;
    if (tries > 200) throw new Error("the server does not answer");
    await sleep(200);
  }
  const begun = performance.now();
  const open = new Set<Promise<void>>();
  let late = 0;
  let next = 0;
  while (next < seconds * 1000) {
    const wait = begun + next - performance.now();
    if (wait > 1) await sleep(wait);
    if (open.size >= MOST_OPEN) late++;
    else {
      const visit: Promise<void> = pick()(asker(), data)
        .catch((error) => bad("visit", (error as Error).message))
        .finally(() => open.delete(visit));
      open.add(visit);
    }
    next += 1000 / (next > (seconds * 2000) / 3 ? rate * jump : rate);
  }
  await Promise.all(open);
  if (late) console.log(`${late} visits could not begin, because ${MOST_OPEN} were open`);
  if (!report() || late) process.exitCode = 1;
  await slowest();
} finally {
  await stop();
}
process.exit();
