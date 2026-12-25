/**
 * The program behind a pool that lends a connection for one transaction only, as PgBouncer does in
 * production. The small pool here has two connections and hands them out in turn.
 */
import { createServer, type Socket } from "node:net";
import pg from "pg";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildApp } from "../src/app.ts";
import { asAccount, connect, type Db, sql } from "../src/db.ts";
import { env } from "../src/env.ts";
import { SESSION_COOKIE } from "../src/http.ts";
import { startJobs, stopJobs } from "../src/jobs.ts";
import { announce } from "../src/live.ts";
import { settings } from "../src/settings.ts";
import { lastText } from "../src/sms.ts";
import { startTest } from "./help.ts";
import { maker } from "./make.ts";

/** Takes whole messages of the database protocol off the front. A message starts with its type and length. */
function messages(buffer: Buffer): { whole: Buffer[]; rest: Buffer } {
  const whole: Buffer[] = [];
  while (buffer.length >= 5 && buffer.length > buffer.readInt32BE(1)) {
    const end = buffer.readInt32BE(1) + 1;
    whole.push(buffer.subarray(0, end));
    buffer = buffer.subarray(end);
  }
  return { whole, rest: buffer };
}

interface Server {
  socket: Socket;
  user?: Client;
}
interface Client {
  socket: Socket;
  server?: Server;
  held: Buffer[];
  /** Requests sent to the database and not yet answered. */
  open: number;
}

async function transactionPool(url: string, size: number) {
  const free: Server[] = [];
  const waiting: Client[] = [];
  const direct: Socket[] = [];

  const lend = (server: Server, client: Client) => {
    server.user = client;
    client.server = server;
    for (const message of client.held.splice(0)) server.socket.write(message);
  };
  const takeBack = (server: Server) => {
    server.user!.server = undefined;
    server.user = undefined;
    const next = waiting.shift();
    if (next) lend(server, next);
    else free.push(server);
  };

  for (let number = 0; number < size; number++) {
    // Signed in by the driver, and from then on only bytes are passed on.
    const signedIn = new pg.Client({ connectionString: url });
    await signedIn.connect();
    // It hears nothing any more, and only notices when the socket is closed at the end.
    signedIn.on("error", () => {});
    const { stream } = (signedIn as unknown as { connection: { stream: Socket } }).connection;
    stream.removeAllListeners("data");
    const server: Server = { socket: stream };
    let buffer: Buffer = Buffer.alloc(0);
    stream.on("data", (data: Buffer) => {
      const { whole, rest } = messages(Buffer.concat([buffer, data]));
      buffer = rest;
      for (const message of whole) {
        const client = server.user;
        // What arrives for nobody is lost, as with PgBouncer. That is why LISTEN needs its own connection.
        if (!client) continue;
        client.socket.write(message);
        // "Ready", and not inside a transaction.
        if (message[0] === 0x5a && --client.open === 0 && message[5] === 0x49) takeBack(server);
      }
    });
    direct.push(stream);
    free.push(server);
  }

  const proxy = createServer((socket) => {
    const client: Client = { socket, held: [], open: 0 };
    let buffer: Buffer = Buffer.alloc(0);
    let started = false;
    socket.on("error", () => {});
    socket.on("data", (data: Buffer) => {
      buffer = Buffer.concat([buffer, data]);
      if (!started) {
        if (buffer.length < 4 || buffer.length < buffer.readInt32BE(0)) return;
        // Connection options are ignored. No password is asked: "signed in" and "ready".
        buffer = buffer.subarray(buffer.readInt32BE(0));
        started = true;
        socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49]));
      }
      const { whole, rest } = messages(buffer);
      buffer = rest;
      for (const message of whole) {
        if (message[0] === 0x58) return socket.end();
        // A simple query or the end of an extended one: each is answered by one "ready".
        if (message[0] === 0x51 || message[0] === 0x53) client.open++;
        if (client.server) client.server.socket.write(message);
        else {
          client.held.push(message);
          if (waiting.includes(client)) continue;
          const server = free.shift();
          if (server) lend(server, client);
          else waiting.push(client);
        }
      }
    });
  });
  await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));

  const pooled = new URL(url);
  pooled.hostname = "127.0.0.1";
  pooled.port = String((proxy.address() as { port: number }).port);
  return {
    url: pooled.href,
    close: () => {
      proxy.close();
      for (const socket of direct) socket.destroy();
    },
  };
}

let pool: Awaited<ReturnType<typeof transactionPool>>;
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  pool = await transactionPool(env.DATABASE_URL, 2);
  // Direct, as in production: the job queue here, and the listener of the live socket in buildApp.
  await startJobs(env.DATABASE_URL);
  db = connect(pool.url, 8);
  app = await buildApp(db);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await stopJobs();
  await db.destroy();
  pool.close();
});

async function call(method: "GET" | "POST" | "PUT", url: string, ip: string, body?: object, cookie?: string) {
  return app.inject({
    method,
    url: `/v1${url}`,
    remoteAddress: ip,
    headers: {
      origin: env.SITE_URL,
      "accept-language": "en",
      ...(method !== "GET" && { "idempotency-key": crypto.randomUUID() }),
      ...(cookie && { cookie }),
    },
    ...(body && { payload: body }),
  });
}

/** A name may hold no digits. */
const nameOf = (what: string, number: number) => `${what} ${"ABCDEFGHIJKL"[number]}`;

async function signIn(number: number) {
  const ip = `10.77.${number}.1`;
  const phone = `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  const asked = await call("POST", "/auth/codes", ip, { contact: phone });
  // The browser is remembered by what came with the code.
  const browser = asked.cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
  const code = /^\d{6}/.exec(lastText(phone) ?? "")![0];
  const answer = { contact: phone, code, name: nameOf("Person", number), adult: true, language: "en" };
  const reply = await call("POST", "/auth/sessions", ip, answer, browser);
  expect(reply.statusCode).toBe(201);
  const cookie = `${SESSION_COOKIE}=${new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(String(reply.headers["set-cookie"]))![1]}`;
  return { ip, cookie, id: reply.json().id as string };
}

test("each transaction gets another connection", async () => {
  const used: number[] = [];
  for (let turn = 0; turn < 6; turn++) {
    const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(db);
    used.push(rows[0]!.pid);
  }
  expect(new Set(used).size).toBe(2);
  expect(used.every((pid, turn) => turn === 0 || pid !== used[turn - 1])).toBe(true);
});

test("many people at once each write and read only their own", async () => {
  const people = await Promise.all(Array.from({ length: 12 }, (_, number) => signIn(number)));
  await Promise.all(
    people.map(async ({ ip, cookie }, number) => {
      const nominee = { name: nameOf("Nominee", number), relation: "Friend", contact: `nominee${number}@example.in` };
      expect((await call("PUT", "/me/nominee", ip, nominee, cookie)).statusCode).toBe(200);
    }),
  );
  await Promise.all(
    people.map(async ({ ip, cookie, id }, number) => {
      const me = await call("GET", "/me", ip, undefined, cookie);
      expect(me.json()).toMatchObject({ id, name: nameOf("Person", number) });
      const mine = await call("GET", "/me/nominee", ip, undefined, cookie);
      expect(mine.json().nominee.name).toBe(nameOf("Nominee", number));
    }),
  );
});

test("who is signed in ends with the transaction and does not stay on the connection", async () => {
  await asAccount(db, crypto.randomUUID(), async () => {});
  for (let turn = 0; turn < 4; turn++) {
    const { rows } = await sql<{ account: string | null }>`
      select current_setting('app.account_id', true) as account`.execute(db);
    expect(rows[0]!.account || null).toBeNull();
  }
});

test("twelve listings of a partner at once never wait for a second connection", async () => {
  // Set up through a program of its own with a direct connection. Only the listings go through the pool.
  await stopJobs();
  const t = await startTest();
  const make = maker(t);
  const owner = await t.signIn("Office owner");
  await make.verify(owner);
  expect((await owner.post("/office", { name: "Shree Homes", kind: "builder" })).status).toBe(201);
  const made = await owner.post("/office/keys", { name: "Our software", rights: ["listings.write"], days: 1 });
  const homes = [];
  for (let number = 0; number < 12; number++) homes.push(await make.home());

  const replies = await Promise.all(
    homes.map((property, number) =>
      app.inject({
        method: "POST",
        url: "/v1/partner/listings",
        headers: { origin: env.SITE_URL, authorization: `Bearer ${made.body.key}` },
        payload: {
          reference: `P-${number}`,
          intent: "sale",
          sellerRole: "builder",
          property,
          terms: { pricePaise: 50_00_000_00 },
          publicPlace: settings.publicPlaceText,
        },
      }),
    ),
  );
  expect(replies.map((reply) => reply.statusCode)).toEqual(Array(12).fill(201));
  await make.stop();
  await t.stop();
});

test("a direct connection hears what a pooled transaction announces", async () => {
  const listener = new pg.Client({ connectionString: env.DATABASE_URL });
  await listener.connect();
  await listener.query("listen live");
  const heard = new Promise<string>((done) => listener.on("notification", ({ payload }) => done(payload!)));
  const event = { type: "session.ended", session: crypto.randomUUID() } as const;
  await db.transaction().execute((trx) => announce(trx, event));
  expect(JSON.parse(await heard)).toEqual(event);
  await listener.end();
});
