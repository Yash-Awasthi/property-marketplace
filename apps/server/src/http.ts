import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyRequest, type FastifyServerOptions } from "fastify";
import { z } from "zod";
import { actFor, asRequest, bySystem, readFromCopy } from "./acting.ts";
import { sha256 } from "./crypto.ts";
import { asAccount, type Db, now, sql, type Trx } from "./db.ts";
import type { RoleName } from "./db-types.ts";
import { env } from "./env.ts";
import { AppError, type FieldProblem } from "./errors.ts";
import { stores } from "./files.ts";
import { limitReads } from "./limits.ts";
import { dailyLog, serializers } from "./log-files.ts";
import { metrics } from "./metrics.ts";
import { isMissing } from "./object-store.ts";
import { FROM_COPY, OWN_CHANGE } from "./read-copy.ts";
import { type AccountState, refusal, ruleFor, stateOf } from "./restriction.ts";
import { recordSecurity } from "./security.ts";
import { settings } from "./settings.ts";
import { keepable } from "./unkept-text.ts";

export { limit } from "./limits.ts";

export interface Person {
  id: string;
  sessionId: string;
  withPasskey: boolean;
  name: string;
  language: string;
  roles: RoleName[];
  state: AccountState;
  /** A code or passkey was used in the last minutes. */
  fresh: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    person: Person | null;
    /** Signed in to a session that opens only the appeal, and this route is something else. */
    appealOnly: boolean;
  }
  interface FastifyInstance {
    db: Db;
    /** Routes that change something and do not say who may use them. A test keeps this empty. */
    withoutRule: string[];
  }
}

export const SESSION_COOKIE = env.NODE_ENV === "production" ? "__Host-session" : "session";
const CHANGES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** Its rule names the accounts that may appeal. A visitor with the code of the report may too. */
const WITH_CODE = "/v1/complaints/:number/appeal";

/** Nothing here depends on who asks, so nobody is looked up. */
const QUIET = /^\/(health\/|metrics$|v1\/files\/)/;

export const languageOf = (request: FastifyRequest) => {
  const asked = request.headers["accept-language"];
  // Our pages name one language, which is that of the page. A browser sends a list.
  if (asked === "hi" || asked === "en") return asked;
  return request.person?.language ?? (asked?.startsWith("hi") ? "hi" : "en");
};

const file = env.LOG_DIR ? dailyLog(env.LOG_DIR, "api") : undefined;
const logger: FastifyServerOptions["logger"] = env.NODE_ENV !== "test" && {
  level: "info",
  ...(file && { stream: file }),
  // Signed links, report codes, visit tokens, searched places and the values inside errors stay out.
  serializers,
};

export function buildHttp(db: Db): FastifyInstance {
  const app = Fastify({
    logger,
    bodyLimit: 256 * 1024,
    // Only the nearest proxies are believed, or anyone could invent an address and pass the limits.
    trustProxy: (_address, hop) => hop < env.PROXY_HOPS,
    genReqId: () => crypto.randomUUID(),
  });
  metrics(app, db);
  if (file) app.addHook("onClose", () => file.close());
  app.decorate("db", db);
  app.decorate("withoutRule", []);
  app.addHook("onRoute", ({ method, url, config }) => {
    for (const name of [method].flat()) {
      if (CHANGES.has(name) && !ruleFor(name, url, config?.who)) app.withoutRule.push(`${name} ${url}`);
    }
  });
  app.decorateRequest("person", null);
  app.decorateRequest("appealOnly", false);
  app.register(cookie);
  app.register(websocket, { options: { maxPayload: 64 * 1024 } });

  // Runs first and wraps the rest of the request, so every later query knows whom it is for.
  app.addHook("onRequest", (_request, _reply, done) => asRequest(done));
  app.addHook("onRequest", async (request, reply) => {
    reply.header("cache-control", "no-store").header("x-content-type-options", "nosniff");
    // Browsers always name the origin of a change or a socket, so another site cannot act for a signed-in person.
    const { origin } = request.headers;
    const changes = CHANGES.has(request.method) || request.headers.upgrade !== undefined;
    if (changes && origin !== env.SITE_URL && (origin || request.headers.cookie)) throw new AppError("WRONG_ORIGIN");
    const { url = "", config } = request.routeOptions;
    // Another site may show our pictures and lead to our addresses, and load nothing else.
    if (!url.startsWith("/v1/files/")) {
      reply.header("cross-origin-resource-policy", "same-origin");
      const { "sec-fetch-site": from, "sec-fetch-mode": how } = request.headers;
      if (from === "cross-site" && how !== "navigate") throw new AppError("WRONG_ORIGIN");
    }
    if (QUIET.test(url)) return;
    const person = await findPerson(db, request.cookies[SESSION_COOKIE]);
    actFor(person?.id);
    const rule = ruleFor(request.method, url, config.who);
    const refused = person && refusal(person.state, rule);
    if (refused === "APPEAL_ONLY" && !CHANGES.has(request.method)) request.appealOnly = true;
    else if (refused) throw new AppError(refused, { extra: { state: person.state } });
    else request.person = person;
    await limitReads(db, request);
    // Each handler asks again and more exactly. This closes one that forgets, and comes before any field is looked at.
    const forStaff = url.startsWith("/v1/staff/");
    if (forStaff || (url && CHANGES.has(request.method) && rule !== "anyone" && url !== WITH_CODE)) signedIn(request);
    if (forStaff && request.person?.roles.every((role) => role === "member")) throw new AppError("NOT_ALLOWED");
    if (FROM_COPY.has(url) && !request.cookies[OWN_CHANGE]) readFromCopy();
  });
  app.addHook("preValidation", async ({ body, query, params }) => {
    for (const part of [body, query, params]) keepable(part);
  });
  app.addHook("onSend", async (request, reply) => {
    if (!env.READ_DATABASE_URL || !CHANGES.has(request.method) || reply.statusCode >= 400) return;
    const maxAge = settings.readCopy.ownChangeSeconds;
    reply.setCookie(OWN_CHANGE, "1", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: env.NODE_ENV === "production",
      maxAge,
    });
  });

  app.setErrorHandler(async (error, request, reply) => {
    const known = toAppError(error);
    if ((known.code === "NOT_ALLOWED" || known.code === "PASSKEY_NEEDED") && request.url.startsWith("/v1/staff")) {
      await recordSecurity(db, request, "staff_refused", request.person?.id ?? null, {
        route: request.routeOptions.url,
      }).catch((failure) => request.log.error({ err: failure }, "security event not saved"));
    }
    if (known.status >= 500) request.log.error({ err: error }, "request failed");
    const wait = known.extra?.retryAfter;
    if (typeof wait === "number") reply.header("retry-after", wait);
    return reply.status(known.status).send({
      code: known.code,
      message: known.text(languageOf(request)),
      fields: known.fields,
      problems: known.problems ?? (known.fields && allWrong(known.fields)),
      ...known.extra,
      requestId: request.id,
    });
  });
  app.setNotFoundHandler(() => {
    throw new AppError("NOT_FOUND");
  });

  app.get("/health/live", async () => ({ ok: true }));
  // Every balancer asks every few seconds, so the storage is tried less often and the answer is kept.
  let files: { until: number; ready: Promise<boolean> } | undefined;
  app.get("/health/ready", async () => {
    await sql`select 1`.execute(db);
    if (!files || files.until <= Date.now()) files = { until: Date.now() + 30_000, ready: filesReady() };
    if (!(await files.ready)) throw new AppError("TRY_LATER");
    return { ok: true };
  });
  return app;
}

let storeAnswered = false;
/**
 * A full or missing disk refuses the probe first. The file store is asked about a file that need not be there, and
 * only until it has answered once: all servers share it, and most pages open without it.
 */
async function filesReady(): Promise<boolean> {
  if (stores.remote) {
    storeAnswered ||= await stores.remote.size("private/ready").then(() => true, isMissing);
    return storeAnswered;
  }
  const probe = join(env.FILES_DIR, `.ready-${randomUUID()}`);
  try {
    await mkdir(env.FILES_DIR, { recursive: true });
    await writeFile(probe, "ready");
    return true;
  } catch {
    return false;
  } finally {
    await rm(probe, { force: true }).catch(() => {});
  }
}

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof z.ZodError) {
    return new AppError("BAD_REQUEST", {
      fields: Object.fromEntries(error.issues.map((issue) => [issue.path.join("."), issue.message])),
      problems: Object.fromEntries(error.issues.map((issue) => [issue.path.join("."), problemOf(issue)])),
    });
  }
  const status = (error as { statusCode?: number }).statusCode;
  if (status === 429) return new AppError("TOO_MANY");
  return new AppError(status && status < 500 ? "BAD_REQUEST" : "SERVER");
}

const allWrong = (fields: Record<string, string>) =>
  Object.fromEntries(Object.keys(fields).map((name) => [name, { code: "wrong" }]));

/** The codes are those of apps/web/lib/field-text.ts. A rule of our own names its code in params. */
export function problemOf(issue: z.core.$ZodIssue): FieldProblem {
  switch (issue.code) {
    case "custom":
      return typeof issue.params?.code === "string" ? (issue.params as unknown as FieldProblem) : { code: "wrong" };
    case "invalid_type":
      if (issue.message.endsWith("received undefined")) return { code: "needed" };
      if (issue.expected === "int") return { code: "not_whole" };
      return { code: issue.expected === "number" ? "not_a_number" : "wrong" };
    case "too_small": {
      const least = Number(issue.minimum);
      if (issue.origin === "string") return least <= 1 ? { code: "needed" } : { code: "too_short", values: { least } };
      return { code: issue.origin === "array" ? "too_few" : "too_small", values: { least } };
    }
    case "too_big": {
      const most = Number(issue.maximum);
      if (issue.origin === "string") return { code: "too_long", values: { most } };
      return { code: issue.origin === "array" ? "too_many" : "too_large", values: { most } };
    }
    case "invalid_format":
      if (issue.format === "date" || issue.format === "datetime") return { code: "not_a_date" };
      return { code: issue.format === "url" ? "not_an_address" : "wrong" };
    case "invalid_value":
      return { code: "wrong_choice" };
    case "unrecognized_keys":
      return { code: "unknown_field" };
    default:
      return { code: "wrong" };
  }
}

const findPerson = bySystem(personOf);
async function personOf(db: Db, token: string | undefined): Promise<Person | null> {
  if (!token) return null;
  const row = await db
    .selectFrom("session")
    .innerJoin("account", "account.id", "session.accountId")
    .where("session.tokenHash", "=", sha256(token))
    .where("session.revokedAt", "is", null)
    .where("session.expiresAt", ">", now)
    // A banned person comes in only by a session made for the appeal, and that session never becomes more.
    .where((eb) =>
      eb.or([
        eb.and([eb("account.status", "in", ["active", "restricted"]), eb("session.scope", "=", "full")]),
        eb.and([eb("account.status", "=", "suspended"), eb("session.scope", "=", "appeal")]),
      ]),
    )
    .select((eb) => [
      "account.id",
      "session.id as sessionId",
      "session.withPasskey",
      "account.displayName as name",
      "account.language",
      "account.status",
      "account.deleteAfter",
      sql<boolean>`greatest(session.fresh_until, session.created_at + make_interval(mins => ${settings.freshMinutes})) > now()`.as(
        "fresh",
      ),
      sql<RoleName[]>`array(select role::text from account_role where account_id = ${eb.ref("account.id")})`.as(
        "roles",
      ),
    ])
    .executeTakeFirst();
  if (!row) return null;
  const { status, deleteAfter, ...person } = row;
  return { ...person, state: stateOf({ status, deleteAfter }) };
}

export function signedIn(request: FastifyRequest): Person {
  if (!request.person) throw new AppError(request.appealOnly ? "APPEAL_ONLY" : "SIGN_IN");
  return request.person;
}

/** The bytes of a file as they arrive. Fields arrive as a ready object, which is no file. */
export function bytesOf(request: FastifyRequest): Readable {
  if (!(request.body instanceof Readable)) throw new AppError("FILE_REFUSED");
  return request.body;
}

/** For changes that a thief with an open session must not make. */
export function requireFresh(request: FastifyRequest): Person {
  const person = signedIn(request);
  if (!person.fresh) throw new AppError("FRESH_CHECK");
  return person;
}

export function staff(request: FastifyRequest, ...roles: RoleName[]): Person {
  const person = signedIn(request);
  if (!person.roles.some((role) => roles.includes(role) || role === "admin")) throw new AppError("NOT_ALLOWED");
  if (env.STAFF_PASSKEY === "on" && !person.withPasskey) throw new AppError("PASSKEY_NEEDED");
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
      .insertInto("requestKey")
      .values({ accountId: person.id, key: id, requestHash: hash })
      .onConflict((conflict) => conflict.doNothing())
      .returning("key")
      .executeTakeFirst();
    if (!first) {
      const earlier = await trx
        .selectFrom("requestKey")
        .where("accountId", "=", person.id)
        .where("key", "=", id)
        .select(["requestHash", "response"])
        .executeTakeFirstOrThrow();
      if (!hash.equals(earlier.requestHash)) throw new AppError("KEY_REUSED");
      return (earlier.response as { body: T }).body;
    }
    const body = await work(trx, person);
    await trx
      .updateTable("requestKey")
      // Row counts from the database are BigInt, which JSON refuses.
      .set({
        response: JSON.stringify({ body: body ?? null }, (_key, value) =>
          typeof value === "bigint" ? Number(value) : value,
        ),
      })
      .where("accountId", "=", person.id)
      .where("key", "=", id)
      .execute();
    return body;
  });
}

export const idParam = z.object({ id: z.uuid() });
