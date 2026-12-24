import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { z } from "zod";
import { sha256 } from "./crypto.ts";
import { asAccount, type Db, now, sql, type Trx } from "./db.ts";
import type { RoleName } from "./db-types.ts";
import { env } from "./env.ts";
import { AppError } from "./errors.ts";

export interface Person {
  id: string;
  sessionId: string;
  name: string;
  language: string;
  roles: RoleName[];
}

declare module "fastify" {
  interface FastifyRequest {
    person: Person | null;
  }
  interface FastifyInstance {
    db: Db;
  }
}

export const SESSION_COOKIE = env.NODE_ENV === "production" ? "__Host-session" : "session";
const CHANGES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const languageOf = (request: FastifyRequest) =>
  request.person?.language ?? (request.headers["accept-language"]?.startsWith("hi") ? "hi" : "en");

export function buildHttp(db: Db): FastifyInstance {
  const app = Fastify({
    logger:
      env.NODE_ENV === "test" ? false : { level: "info", redact: ["req.headers.cookie", "req.headers.authorization"] },
    bodyLimit: 256 * 1024,
    trustProxy: env.NODE_ENV === "production",
    genReqId: () => crypto.randomUUID(),
  });
  app.decorate("db", db);
  app.decorateRequest("person", null);
  app.register(cookie);
  app.register(websocket, { options: { maxPayload: 16 * 1024 } });

  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store").header("x-content-type-options", "nosniff");
    // Browsers always name the origin of a change or a socket, so another site cannot act for a signed-in person.
    const { origin } = request.headers;
    const changes = CHANGES.has(request.method) || request.headers.upgrade !== undefined;
    if (changes && origin !== env.SITE_URL && (origin || request.headers.cookie)) throw new AppError("WRONG_ORIGIN");
    request.person = await findPerson(db, request.cookies[SESSION_COOKIE]);
  });

  app.setErrorHandler((error, request, reply) => {
    const known = toAppError(error);
    if (known.status >= 500) request.log.error({ err: error }, "request failed");
    const wait = known.extra?.retryAfter;
    if (typeof wait === "number") reply.header("retry-after", wait);
    reply.status(known.status).send({
      code: known.code,
      message: known.text(languageOf(request)),
      fields: known.fields,
      ...known.extra,
      requestId: request.id,
    });
  });
  app.setNotFoundHandler(() => {
    throw new AppError("NOT_FOUND");
  });

  app.get("/health/live", async () => ({ ok: true }));
  app.get("/health/ready", async () => {
    await sql`select 1`.execute(db);
    return { ok: true };
  });
  return app;
}

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof z.ZodError) {
    return new AppError("BAD_REQUEST", {
      fields: Object.fromEntries(error.issues.map((issue) => [issue.path.join("."), issue.message])),
    });
  }
  const status = (error as { statusCode?: number }).statusCode;
  if (status === 429) return new AppError("TOO_MANY");
  return new AppError(status && status < 500 ? "BAD_REQUEST" : "SERVER");
}

async function findPerson(db: Db, token: string | undefined): Promise<Person | null> {
  if (!token) return null;
  const row = await db
    .selectFrom("session")
    .innerJoin("account", "account.id", "session.account_id")
    .where("session.token_hash", "=", sha256(token))
    .where("session.revoked_at", "is", null)
    .where("session.expires_at", ">", now)
    .where("account.status", "in", ["active", "restricted"])
    .select((eb) => [
      "account.id",
      "session.id as sessionId",
      "account.display_name as name",
      "account.language",
      sql<RoleName[]>`array(select role::text from account_role where account_id = ${eb.ref("account.id")})`.as(
        "roles",
      ),
    ])
    .executeTakeFirst();
  return row ?? null;
}

export function signedIn(request: FastifyRequest): Person {
  if (!request.person) throw new AppError("SIGN_IN");
  return request.person;
}

export function staff(request: FastifyRequest, ...roles: RoleName[]): Person {
  const person = signedIn(request);
  if (!person.roles.some((role) => roles.includes(role) || role === "admin")) throw new AppError("NOT_ALLOWED");
  return person;
}

/**
 * Runs a change for the signed-in person in one transaction. If the browser
 * repeats a request with the same Idempotency-Key, it gets the first answer.
 */
export function change<T>(request: FastifyRequest, work: (trx: Trx, person: Person) => Promise<T>): Promise<T> {
  const person = signedIn(request);
  const key = request.headers["idempotency-key"];
  return asAccount(request.server.db, person.id, async (trx) => {
    if (key === undefined) return work(trx, person);
    const id = z.uuid().parse(key);
    const hash = sha256(`${request.method} ${request.url} ${JSON.stringify(request.body ?? null)}`);
    const first = await trx
      .insertInto("request_key")
      .values({ account_id: person.id, key: id, request_hash: hash })
      .onConflict((conflict) => conflict.doNothing())
      .returning("key")
      .executeTakeFirst();
    if (!first) {
      const earlier = await trx
        .selectFrom("request_key")
        .where("account_id", "=", person.id)
        .where("key", "=", id)
        .select(["request_hash", "response"])
        .executeTakeFirstOrThrow();
      if (!hash.equals(earlier.request_hash)) throw new AppError("KEY_REUSED");
      return (earlier.response as { body: T }).body;
    }
    const body = await work(trx, person);
    await trx
      .updateTable("request_key")
      .set({ response: JSON.stringify({ body: body ?? null }) })
      .where("account_id", "=", person.id)
      .where("key", "=", id)
      .execute();
    return body;
  });
}

/** Counts a try against a limit. The count is kept even if the request then fails. */
export async function limit(db: Db, bucket: string, most: number, seconds: number): Promise<void> {
  const { hits, wait } = await db
    .insertInto("rate_limit")
    .values({ bucket, hits: 1, resets_at: sql`now() + make_interval(secs => ${seconds})` })
    .onConflict((conflict) =>
      conflict.column("bucket").doUpdateSet({
        hits: sql`case when rate_limit.resets_at < now() then 1 else rate_limit.hits + 1 end`,
        resets_at: sql`case when rate_limit.resets_at < now() then excluded.resets_at else rate_limit.resets_at end`,
      }),
    )
    .returning(["hits", sql<number>`ceil(extract(epoch from resets_at - now()))::int`.as("wait")])
    .executeTakeFirstOrThrow();
  if (hits > most) throw new AppError("TOO_MANY", { extra: { retryAfter: wait } });
}

export const idParam = z.object({ id: z.uuid() });
