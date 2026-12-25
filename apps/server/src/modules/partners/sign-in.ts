/** Sign-in through the office's own account system (OpenID Connect), only for people the office already knows. */
import { createHash, createPublicKey, type JsonWebKeyInput, verify } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { decrypt, encrypt, keyedHash, keyedHashes, newToken, same } from "../../crypto.ts";
import { asAccount, type Db, now, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { languageOf, limit, requireFresh, signedIn } from "../../http.ts";
import { addressOf } from "../../limits.ts";
import { callOutside, outside, outsideUrl } from "../../partner-events.ts";
import { accountOf, contact, startSession } from "../identity.ts";
import { leaderOf } from "./keys.ts";

const COOKIE = "office_sign_in";
const COOKIE_OPTIONS = {
  path: "/v1/auth/office",
  httpOnly: true,
  sameSite: "lax",
  secure: env.NODE_ENV === "production",
} as const;
const MINUTES = 10;
const MOST = 64 * 1024;
const callback = () => `${env.SITE_URL}/v1/auth/office/callback`;

const recordName = (domain: string) => `_office-signin.${domain}`;
const recordOf = (office: string, domain: string) => (hash: Buffer) =>
  `office-signin=${hash.toString("base64url")}:${office.slice(0, 8)}:${domain}`;
const recordText = (office: string, domain: string) => `domain|${office}|${domain}`;

const settingsIn = z.strictObject({
  issuer: z
    .string()
    .trim()
    .max(300)
    .refine((value) => outsideUrl(value) !== null && !value.includes("?"), "An https address"),
  clientId: z.string().trim().min(1).max(200),
  clientSecret: z.string().min(1).max(500),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "A domain like example.com"),
});

async function json(url: string, call: Parameters<typeof callOutside>[1]): Promise<Record<string, unknown>> {
  const answer = await callOutside(url, call);
  if (answer.status !== 200) throw new Error(`the issuer answered ${answer.status}`);
  return JSON.parse(answer.body);
}

async function discover(issuer: string) {
  const found = await json(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`, {
    method: "GET",
    most: MOST,
  });
  const endpoints = z
    .object({
      issuer: z.literal(issuer),
      authorization_endpoint: z.url({ protocol: /^https$/ }),
      token_endpoint: z.url({ protocol: /^https$/ }),
      jwks_uri: z.url({ protocol: /^https$/ }),
    })
    .parse(found);
  return endpoints;
}

const part = (text: string) => JSON.parse(Buffer.from(text, "base64url").toString("utf8"));

type Jwk = { kty?: string; kid?: string; use?: string };

/** The address that the id token proves, or an error. */
export function readIdToken(
  token: string,
  keys: Jwk[],
  wanted: { issuer: string; clientId: string; nonce: string },
): string {
  const [head, body, signed, more] = token.split(".");
  if (!head || !body || !signed || more !== undefined) throw new Error("not an id token");
  const header = z.object({ alg: z.enum(["RS256", "ES256"]), kid: z.string().optional() }).parse(part(head));
  const type = header.alg === "RS256" ? "RSA" : "EC";
  const fitting = keys.filter(
    (key) => key.kty === type && (!key.use || key.use === "sig") && (!header.kid || key.kid === header.kid),
  );
  if (fitting.length !== 1) throw new Error("no key of the issuer fits");
  const key = createPublicKey({ key: fitting[0] as JsonWebKeyInput["key"], format: "jwk" });
  if (type === "EC" && key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new Error("wrong curve");
  const good = verify(
    "sha256",
    Buffer.from(`${head}.${body}`),
    { key, dsaEncoding: "ieee-p1363" },
    Buffer.from(signed, "base64url"),
  );
  if (!good) throw new Error("wrong signature");
  const seconds = Date.now() / 1000;
  const claims = z
    .object({
      iss: z.literal(wanted.issuer),
      aud: z.union([z.string(), z.array(z.string())]),
      azp: z.literal(wanted.clientId).optional(),
      exp: z.number().gt(seconds - 60),
      iat: z.number().lt(seconds + 60),
      nonce: z.literal(wanted.nonce),
      email: z.string(),
      email_verified: z.literal(true),
    })
    .parse(part(body));
  const audience = [claims.aud].flat();
  if (!audience.includes(wanted.clientId) || (audience.length > 1 && !claims.azp)) throw new Error("not for us");
  return claims.email.toLowerCase();
}

const proved = (db: Db) =>
  db
    .selectFrom("organisationSignIn")
    .innerJoin("organisation", "organisation.id", "organisationSignIn.organisationId")
    .where("organisationSignIn.provedAt", "is not", null)
    .where("organisation.closedAt", "is", null)
    .select(["organisationId", "issuer", "clientId", "secretEncrypted", "domain"]);

/** The account that the office may let in: its own member or invited person, and never one of our staff. */
async function known(trx: Trx, office: string, email: string): Promise<string | null> {
  const account = await accountOf(trx, email);
  if (!account) return null;
  const { status } = await trx
    .selectFrom("account")
    .where("id", "=", account)
    .select("status")
    .executeTakeFirstOrThrow();
  if (status === "suspended" || status === "deleted") return null;
  const staffRole = await trx
    .selectFrom("accountRole")
    .where("accountId", "=", account)
    .where("role", "!=", "member")
    .select("role")
    .executeTakeFirst();
  if (staffRole) return null;
  const member = await trx
    .selectFrom("organisationMember")
    .where("organisationId", "=", office)
    .where("accountId", "=", account)
    .where("leftAt", "is", null)
    .select("accountId")
    .executeTakeFirst();
  if (member) return account;
  const invited = await trx
    .selectFrom("organisationInvite")
    .where("organisationId", "=", office)
    .where("contactHash", "in", keyedHashes(email))
    .where("answeredAt", "is", null)
    .where("endsAt", ">", now)
    .select("id")
    .executeTakeFirst();
  return invited ? account : null;
}

async function finish(db: Db, request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const query = z.object({ code: z.string().min(1).max(4000), state: z.string().max(100) }).parse(request.query);
  const kept = z
    .object({ state: z.string(), nonce: z.string(), verifier: z.string(), office: z.string(), ends: z.number() })
    .parse(JSON.parse(decrypt(Buffer.from(request.cookies[COOKIE] ?? "", "base64url"))));
  if (kept.ends < Date.now() || !same(Buffer.from(kept.state), Buffer.from(query.state))) {
    throw new Error("another or an old sign-in");
  }
  const row = await asSystem(() => proved(db).where("organisationId", "=", kept.office).executeTakeFirstOrThrow());
  const found = await discover(row.issuer);
  const basic = [row.clientId, decrypt(row.secretEncrypted)].map(encodeURIComponent).join(":");
  const answer = await json(found.token_endpoint, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(basic).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: query.code,
      redirect_uri: callback(),
      code_verifier: kept.verifier,
    }).toString(),
    most: MOST,
  });
  const { keys } = await json(found.jwks_uri, { method: "GET", most: MOST });
  const email = readIdToken(String(answer.id_token), keys as Jwk[], {
    issuer: row.issuer,
    clientId: row.clientId,
    nonce: kept.nonce,
  });
  const address = contact.parse(email);
  if (address.kind !== "email" || address.value.split("@")[1] !== row.domain) throw new Error("another domain");
  await asSystem(() =>
    db.transaction().execute(async (trx) => {
      const account = await known(trx, row.organisationId, address.value);
      if (!account) throw new Error("not a person of this office");
      await startSession(trx, request, reply, account);
    }),
  );
}

export function signInRoutes(app: FastifyInstance) {
  const { db } = app;

  app.get("/office/sign-in", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const office = await leaderOf(trx, person);
      const row = await trx
        .selectFrom("organisationSignIn")
        .where("organisationId", "=", office)
        .select(["issuer", "clientId", "domain", "provedAt"])
        .executeTakeFirst();
      if (!row) return { signIn: null, redirectUrl: callback() };
      return {
        signIn: {
          ...row,
          record: {
            name: recordName(row.domain),
            value: recordOf(office, row.domain)(keyedHash(recordText(office, row.domain))),
          },
          startUrl: `${env.SITE_URL}/v1/auth/office/start?domain=${row.domain}`,
        },
        redirectUrl: callback(),
      };
    });
  });

  app.put("/office/sign-in", { config: { who: "active" } }, async (request, reply) => {
    const person = requireFresh(request);
    const body = settingsIn.parse(request.body);
    await asAccount(db, person.id, async (trx) => {
      const office = await leaderOf(trx, person);
      await asSystem(async () => {
        const mine = await trx
          .selectFrom("organisationMember")
          .where("organisationId", "=", office)
          .where("accountId", "=", person.id)
          .where("role", "=", "owner")
          .select("accountId")
          .executeTakeFirst();
        if (!mine) throw new AppError("OFFICE_RIGHT");
        // An office that never proved the domain does not keep it from its owner.
        await trx
          .deleteFrom("organisationSignIn")
          .where("domain", "=", body.domain)
          .where("organisationId", "!=", office)
          .where("provedAt", "is", null)
          .execute();
        const taken = await trx
          .selectFrom("organisationSignIn")
          .where("domain", "=", body.domain)
          .where("organisationId", "!=", office)
          .select("domain")
          .executeTakeFirst();
        if (taken) {
          throw new AppError("BAD_REQUEST", {
            fields: { domain: "Another office signs in with this domain" },
            problems: { domain: { code: "wrong_choice" } },
          });
        }
        const before = await trx
          .selectFrom("organisationSignIn")
          .where("organisationId", "=", office)
          .select(["domain", "provedAt"])
          .executeTakeFirst();
        const values = {
          issuer: body.issuer,
          clientId: body.clientId,
          secretEncrypted: encrypt(body.clientSecret),
          domain: body.domain,
          provedAt: before?.domain === body.domain ? before.provedAt : null,
          createdBy: person.id,
        };
        await trx
          .insertInto("organisationSignIn")
          .values({ organisationId: office, ...values })
          .onConflict((conflict) => conflict.column("organisationId").doUpdateSet(values))
          .execute();
      });
      await audit(trx, person.id, "office.sign_in", { type: "organisation", id: office }, null, {
        domain: body.domain,
      });
    });
    return reply.status(204).send();
  });

  app.post("/office/sign-in/proof", { config: { who: "active" } }, async (request) => {
    const person = requireFresh(request);
    const { office, domain } = await asAccount(db, person.id, async (trx) => {
      const mine = await leaderOf(trx, person);
      const row = await trx
        .selectFrom("organisationSignIn")
        .where("organisationId", "=", mine)
        .select("domain")
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      return { office: mine, domain: row.domain };
    });
    await limit(db, `office-domain:${office}`, 20, 3600);
    const records = await outside.txt(recordName(domain)).catch(() => []);
    const wanted = keyedHashes(recordText(office, domain)).map(recordOf(office, domain));
    if (!records.some((pieces) => wanted.includes(pieces.join("")))) {
      throw new AppError("BAD_REQUEST", {
        fields: { domain: "The record is not there yet. It can take some hours." },
        problems: { domain: { code: "wrong" } },
      });
    }
    await asAccount(db, person.id, async (trx) => {
      await asSystem(() =>
        trx
          .updateTable("organisationSignIn")
          .set({ provedAt: now })
          .where("organisationId", "=", office)
          .where("domain", "=", domain)
          .execute(),
      );
    });
    return { proved: true };
  });

  app.delete("/office/sign-in", { config: { who: "restricted" } }, async (request, reply) => {
    const person = requireFresh(request);
    await asAccount(db, person.id, async (trx) => {
      const office = await leaderOf(trx, person);
      await asSystem(() => trx.deleteFrom("organisationSignIn").where("organisationId", "=", office).execute());
      await audit(trx, person.id, "office.sign_in_end", { type: "organisation", id: office }, null);
    });
    return reply.status(204).send();
  });

  app.get("/auth/office/start", async (request, reply) => {
    const { domain } = z.object({ domain: z.string().toLowerCase().max(200) }).parse(request.query);
    await limit(db, `office-signin:${addressOf(request)}`, 30, 3600);
    const row = await asSystem(() => proved(db).where("domain", "=", domain).executeTakeFirst());
    if (!row) throw new AppError("NOT_FOUND");
    const found = await discover(row.issuer).catch((error) => {
      request.log.warn({ err: error }, "issuer of an office not reached");
      throw new AppError("TRY_LATER");
    });
    const [state, nonce, verifier] = [newToken(), newToken(), newToken()];
    const kept = { state, nonce, verifier, office: row.organisationId, ends: Date.now() + MINUTES * 60_000 };
    reply.setCookie(COOKIE, encrypt(JSON.stringify(kept)).toString("base64url"), {
      ...COOKIE_OPTIONS,
      maxAge: MINUTES * 60,
    });
    const url = new URL(found.authorization_endpoint);
    for (const [name, value] of Object.entries({
      response_type: "code",
      client_id: row.clientId,
      redirect_uri: callback(),
      scope: "openid email",
      state,
      nonce,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    }))
      url.searchParams.set(name, value);
    return reply.redirect(url.href);
  });

  app.get("/auth/office/callback", async (request, reply) => {
    await limit(db, `office-signin:${addressOf(request)}`, 30, 3600);
    reply.clearCookie(COOKIE, COOKIE_OPTIONS);
    const language = languageOf(request) === "hi" ? "hi" : "en";
    try {
      await finish(db, request, reply);
    } catch (error) {
      request.log.warn({ err: error }, "sign-in through an office refused");
      const text = {
        en: "You could not be signed in through your office. Sign in with your number or email instead.",
        hi: "दफ़्तर के ज़रिए साइन इन नहीं हो सका। इसकी जगह अपने नंबर या ईमेल से साइन इन करें।",
      }[language];
      return reply.status(403).header("content-type", "text/plain; charset=utf-8").send(text);
    }
    return reply.redirect(`${env.SITE_URL}/${language}/account`);
  });
}
