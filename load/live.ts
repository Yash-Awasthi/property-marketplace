// Load on the live connections of one server process, on a throwaway database.
// node load/live.ts [connections] [events each second] [seconds of events]
// Both ends run on this computer. Above about 16,000 connections Windows runs out of ports unless the range is widened.
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startLocal } from "../apps/server/src/local-postgres.ts";

// Neither is a package of the top folder.
const server = createRequire(new URL("../apps/server/package.json", import.meta.url));
const pg = server("pg");
const WebSocket = createRequire(server.resolve("@fastify/websocket"))("ws");

const [connections = 1000, rate = 50, seconds = 20] = process.argv.slice(2).map(Number);
const PER_ACCOUNT = 10;
const PER_ADDRESS = 100;
const AT_ONCE = 100;

const freePort = () =>
  new Promise<number>((done) => {
    const probe = createServer().listen(0, () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });
const folder = await mkdtemp(join(tmpdir(), "marketplace-load-"));
const database = await startLocal(join(folder, "pg"), await freePort(), false);
const port = await freePort();
const site = `http://localhost:${port}`;

const owner = new pg.Pool({ connectionString: database.ownerUrl, max: 4 });

const people = Array.from({ length: Math.ceil(connections / PER_ACCOUNT) }, () => ({
  id: randomUUID(),
  token: randomBytes(32).toString("base64url"),
}));
const ids = people.map((person) => person.id);
await owner.query(
  `insert into account (id, email_hash, display_name, adult_confirmed_at)
   select id, decode(replace(id::text, '-', ''), 'hex'), 'Load', now() from unnest($1::uuid[]) as id`,
  [ids],
);
await owner.query(
  `insert into session (account_id, token_hash, expires_at)
   select id, hash, now() + interval '1 day' from unnest($1::uuid[], $2::bytea[]) as made (id, hash)`,
  [ids, people.map((person) => createHash("sha256").update(person.token).digest())],
);

const api = spawn(
  process.execPath,
  [
    "--import",
    "data:text/javascript,setInterval(() => process.send(process.memoryUsage()), 500).unref()",
    "apps/server/src/api.ts",
  ],
  {
    cwd: new URL("..", import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_URL: database.apiUrl,
      WORKER_DATABASE_URL: database.workerUrl,
      FILES_DIR: join(folder, "files"),
      SITE_URL: site,
      HOST: "127.0.0.1",
      PORT: String(port),
    },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  },
);
let memory = { rss: 0, heapUsed: 0 };
let most = 0;
api.on("message", (now: typeof memory) => {
  memory = now;
  most = Math.max(most, now.rss);
});

const delays: number[] = [];
const closes = new Map<number, number>();
const sockets: InstanceType<typeof WebSocket>[] = [];
const open = (index: number) =>
  new Promise<void>((done, fail) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/live`, {
      // Every address of 127/8 is this computer, and one address may hold only so many.
      localAddress: `127.0.${1 + Math.floor(index / PER_ADDRESS / 250)}.${1 + (Math.floor(index / PER_ADDRESS) % 250)}`,
      headers: { origin: site, cookie: `session=${people[Math.floor(index / PER_ACCOUNT)]!.token}` },
    });
    socket.on("message", (raw: Buffer) => {
      const event = JSON.parse(raw.toString());
      if (event.type === "ready") done();
      else if (event.data?.sent) delays.push(performance.now() - event.data.sent);
    });
    socket.on("close", (code: number) => {
      closes.set(code, (closes.get(code) ?? 0) + 1);
      fail(new Error(`closed with ${code} before ready`));
    });
    socket.on("error", fail);
    sockets.push(socket);
  });
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const megabytes = (bytes: number) => `${Math.round(bytes / 2 ** 20)} MB`;

try {
  for (let tries = 0; ; tries++) {
    if (await fetch(`http://127.0.0.1:${port}/health/live`).catch(() => null)) break;
    if (tries > 200) throw new Error("the server did not start");
    await sleep(100);
  }
  await sleep(1000);
  const idle = memory.rss;

  const opening = performance.now();
  for (let start = 0; start < connections; start += AT_ONCE) {
    const count = Math.min(AT_ONCE, connections - start);
    await Promise.all(Array.from({ length: count }, (_, i) => open(start + i)));
  }
  console.log(`${connections} connections open in ${((performance.now() - opening) / 1000).toFixed(1)} s`);
  await sleep(1000);
  const full = memory.rss;

  const begun = performance.now();
  const total = rate * seconds;
  const sending: Promise<unknown>[] = [];
  let expected = 0;
  for (let i = 0; i < total; i++) {
    const wait = begun + (i * 1000) / rate - performance.now();
    if (wait > 1) await sleep(wait);
    const to = Math.floor(Math.random() * people.length);
    expected += Math.min(PER_ACCOUNT, connections - to * PER_ACCOUNT);
    const event = { type: "visit.changed", to: [people[to]!.id], data: { sent: performance.now() } };
    sending.push(owner.query("select pg_notify('live', $1)", [JSON.stringify(event)]));
  }
  await Promise.all(sending);
  const took = (performance.now() - begun) / 1000;
  await sleep(2000);

  delays.sort((a, b) => a - b);
  const at = (part: number) => `${delays[Math.floor((delays.length - 1) * part)]?.toFixed(1)} ms`;
  console.log(`${total} events in ${took.toFixed(1)} s, ${delays.length} of ${expected} deliveries`);
  console.log(`delay: 50th ${at(0.5)}, 95th ${at(0.95)}, 99th ${at(0.99)}`);
  console.log(
    `server memory: idle ${megabytes(idle)}, connected ${megabytes(full)}, at the end ${megabytes(memory.rss)} (heap ${megabytes(memory.heapUsed)}), most ${megabytes(most)}`,
  );
  console.log(`closed during the run: ${JSON.stringify(Object.fromEntries(closes))}`);
} finally {
  for (const socket of sockets) socket.terminate();
  api.kill();
  await new Promise((done) => (api.exitCode === null && api.signalCode === null ? api.once("exit", done) : done(null)));
  await owner.end();
  await database.server.stop();
  await rm(folder, { recursive: true, force: true, maxRetries: 10 }).catch(() => {});
}
