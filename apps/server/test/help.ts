import type { Socket } from "node:net";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { buildSearch } from "../src/clock/search-row.ts";
import { connect } from "../src/db.ts";
import { env } from "../src/env.ts";
import { SESSION_COOKIE } from "../src/http.ts";
import { startJobs, stopJobs } from "../src/jobs.ts";
import { lastText } from "../src/sms.ts";
import { DATABASE, PORT } from "./setup.ts";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export interface Reply {
  status: number;
  // biome-ignore lint/suspicious/noExplicitAny: replies are checked by the assertions
  body: any;
  headers: Record<string, unknown>;
}

const digits = (count: number) => Array.from({ length: count }, () => Math.floor(Math.random() * 10)).join("");
export const newPhone = () => `+919${digits(9)}`;

export async function startTest() {
  const db = connect(env.DATABASE_URL, 20);
  const owner = new pg.Pool({ connectionString: `postgres://owner:dev-only@localhost:${PORT}/${DATABASE}`, max: 4 });
  // The search reads prepared rows, which the worker builds. A test looks at once, so they are built before a look.
  const worker = connect(env.WORKER_DATABASE_URL, 1);
  await startJobs(env.DATABASE_URL);
  const app = await buildApp(db);
  await app.ready();

  function client(cookie?: string, ip = `10.${digits(2)}.${digits(2)}.${digits(2)}`) {
    /** What the server remembers about this browser apart from the session, such as the code it asked for. */
    const jar = new Map<string, string>(cookie ? [[SESSION_COOKIE, cookie]] : []);
    const call = async (
      method: Method,
      url: string,
      body?: unknown,
      headers: Record<string, string> = {},
    ): Promise<Reply> => {
      if (method === "GET" && /^\/(search|home|projects|localities|sitemap|properties\/[^/]+\/similar)/.test(url)) {
        await buildSearch(worker);
      }
      const raw = Buffer.isBuffer(body);
      const response = await app.inject({
        method,
        url: `/v1${url}`,
        remoteAddress: ip,
        headers: {
          origin: env.SITE_URL,
          "accept-language": "en",
          ...(jar.size && { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ") }),
          // The website sends one with every change, so every test does too.
          ...(method !== "GET" && { "idempotency-key": crypto.randomUUID() }),
          ...(raw && { "content-type": "application/octet-stream" }),
          ...headers,
        },
        ...(body !== undefined && { payload: body as object }),
      });
      for (const { name, value } of response.cookies) {
        // A test keeps the session it was given, also after the server has ended it.
        if (name !== SESSION_COOKIE && name !== "signed_in") jar.set(name, value);
      }
      const json = String(response.headers["content-type"]).includes("json");
      return {
        status: response.statusCode,
        body: json ? response.json() : response.rawPayload,
        headers: response.headers,
      };
    };
    return {
      cookie,
      ip,
      get: (url: string, headers?: Record<string, string>) => call("GET", url, undefined, headers),
      post: (url: string, body: unknown = {}, headers?: Record<string, string>) => call("POST", url, body, headers),
      put: (url: string, body: unknown = {}, headers?: Record<string, string>) => call("PUT", url, body, headers),
      patch: (url: string, body: unknown = {}, headers?: Record<string, string>) => call("PATCH", url, body, headers),
      delete: (url: string, headers?: Record<string, string>) => call("DELETE", url, undefined, headers),
    };
  }

  const codeFor = (phone: string) => /^\d{6}/.exec(lastText(phone) ?? "")![0];

  async function signIn(name: string, phone = newPhone(), headers?: Record<string, string>) {
    const visitor = client();
    await visitor.post("/auth/codes", { contact: phone });
    const person = { contact: phone, code: codeFor(phone), name, adult: true, language: "en" };
    const reply = await visitor.post("/auth/sessions", person, headers);
    if (reply.status !== 201) throw new Error(`sign-in failed: ${JSON.stringify(reply.body)}`);
    const cookie = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(String(reply.headers["set-cookie"]))![1]!;
    return { ...client(cookie), id: reply.body.id as string, phone };
  }

  const makeStaff = (accountId: string, role: string) =>
    owner.query("insert into account_role (account_id, role) values ($1, $2) on conflict do nothing", [
      accountId,
      role,
    ]);

  return {
    app,
    db,
    owner,
    client,
    signIn,
    codeFor,
    makeStaff,
    async stop() {
      await app.close();
      await stopJobs();
      await worker.destroy();
      await db.destroy();
      await owner.end();
    },
  };
}

/** A trial connection has no network behind it, and the server counts connections by address. */
export const socketFrom = (address = "10.9.9.9") => ({ remoteAddress: address }) as unknown as Socket;

export type Test = Awaited<ReturnType<typeof startTest>>;
export type Client = Awaited<ReturnType<Test["signIn"]>>;
