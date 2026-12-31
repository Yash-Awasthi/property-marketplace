import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem, bySystem } from "../acting.ts";
import { type Db, now, sql, type Trx } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { change, limit, type Person, requireFresh, signedIn } from "../http.ts";
import { addressOf } from "../limits.ts";
import { notify } from "../notify.ts";
import { recordSecurity } from "../security.ts";
import { settings } from "../settings.ts";
import { freshUntil, startSession } from "./identity.ts";

const rpID = new URL(env.SITE_URL).hostname;
/** The account as the password manager knows it. */
const handleOf = (accountId: string) => Buffer.from(accountId.replaceAll("-", ""), "hex");
const answer = z.looseObject({
  id: z.string().max(1000),
  response: z.looseObject({ clientDataJSON: z.string().max(5000) }),
});

const keep = (db: Db, challenge: string, accountId: string | null) =>
  asSystem(() =>
    db
      .insertInto("passkeyChallenge")
      .values({ challenge, accountId, expiresAt: sql`now() + interval '5 minutes'` })
      .execute(),
  );

/** Open questions of one account are counted, so they cannot be piled up. */
const ask = (db: Db, challenge: string, accountId: string) =>
  db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(hashtext(${accountId}))`.execute(trx);
    const open = await trx
      .selectFrom("passkeyChallenge")
      .where("accountId", "=", accountId)
      .where("expiresAt", ">", now)
      .select("challenge")
      .execute();
    if (open.length >= settings.passkeyChallenges) throw new AppError("TOO_MANY");
    await keep(trx, challenge, accountId);
  });

const STAFF_KEYS = 2;
const isStaff = (person: Person) => person.roles.some((role) => ["reviewer", "support", "admin"].includes(role));

/** A field error, so that the person is told what is wrong and not only that something is. */
const refuse = (code: "BAD_REQUEST" | "WRONG_STEP", field: string, message: string) =>
  new AppError(code, { fields: { [field]: message }, problems: { [field]: { code: "wrong" } } });

/** The question named in what the device signed. A visitor writes these words, so they can be anything. */
function questionIn(clientDataJSON: string) {
  try {
    const said = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8"));
    return z.looseObject({ challenge: z.string().regex(/^[\w-]+$/) }).parse(said).challenge;
  } catch {
    throw new AppError("BAD_REQUEST");
  }
}

/** Each question can be answered once. */
const take = bySystem(takeQuestion);
async function takeQuestion(db: Db, clientDataJSON: string): Promise<{ challenge: string; accountId: string | null }> {
  const challenge = questionIn(clientDataJSON);
  const row = await db
    .deleteFrom("passkeyChallenge")
    .where("challenge", "=", challenge)
    .where("expiresAt", ">", now)
    .returning(["challenge", "accountId"])
    .executeTakeFirst();
  if (!row) throw new AppError("CODE_WRONG");
  return row;
}

export async function passkeys(app: FastifyInstance) {
  const { db } = app;

  /** Someone who took over a staff phone number must not be able to change its passkeys. */
  async function mayChange(person: Person) {
    if (person.withPasskey || person.roles.every((role) => role === "member")) return;
    const first = await db
      .selectFrom("passkey")
      .where("accountId", "=", person.id)
      .select("accountId")
      .executeTakeFirst();
    if (first) throw new AppError("PASSKEY_NEEDED");
  }

  app.get("/auth/passkeys", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("passkey")
      .where("accountId", "=", person.id)
      .select(["credentialId", "name", "createdAt", "lastUsedAt"])
      .orderBy("createdAt")
      .execute();
    return {
      rpId: rpID,
      userId: handleOf(person.id).toString("base64url"),
      items: rows.map(({ credentialId, ...row }) => ({ id: credentialId.toString("base64url"), ...row })),
    };
  });

  app.post("/auth/passkeys/new", async (request) => {
    const person = requireFresh(request);
    await mayChange(person);
    const existing = await db.selectFrom("passkey").where("accountId", "=", person.id).select("credentialId").execute();
    const options = await generateRegistrationOptions({
      rpName: env.SITE_NAME,
      rpID,
      userName: person.name,
      userID: new Uint8Array(handleOf(person.id)),
      attestationType: "none",
      excludeCredentials: existing.map((row) => ({ id: row.credentialId.toString("base64url") })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    await ask(db, options.challenge, person.id);
    return options;
  });

  app.post("/auth/passkeys", async (request, reply) => {
    const person = requireFresh(request);
    await mayChange(person);
    const body = z.object({ name: z.string().trim().min(1).max(60), answer }).parse(request.body);
    const asked = await take(db, body.answer.response.clientDataJSON);
    if (asked.accountId !== person.id) throw new AppError("CODE_WRONG");
    const checked = await verifyRegistrationResponse({
      response: body.answer as unknown as RegistrationResponseJSON,
      expectedChallenge: asked.challenge,
      expectedOrigin: env.SITE_URL,
      expectedRPID: rpID,
    }).catch(() => null);
    if (!checked?.verified) throw new AppError("CODE_WRONG");
    const { credential } = checked.registrationInfo;
    await change(request, async (trx) => {
      const added = await trx
        .insertInto("passkey")
        .values({
          credentialId: Buffer.from(credential.id, "base64url"),
          accountId: person.id,
          publicKey: Buffer.from(credential.publicKey),
          signCount: credential.counter,
          name: body.name,
        })
        .onConflict((conflict) => conflict.doNothing())
        .returning("accountId")
        .executeTakeFirst();
      if (!added) throw refuse("BAD_REQUEST", "answer", "This passkey is already added.");
      await recordSecurity(trx, request, "passkey_added", person.id);
      await notify(trx, person.id, "security", "passkey_added", `passkey:${credential.id}`);
    });
    return reply.status(201).send({ id: credential.id, name: body.name });
  });

  app.delete("/auth/passkeys/:id", async (request, reply) => {
    const { id } = z.object({ id: z.string().max(1000) }).parse(request.params);
    await mayChange(requireFresh(request));
    await change(request, async (trx, person) => {
      if (isStaff(person)) {
        const held = await trx
          .selectFrom("passkey")
          .where("accountId", "=", person.id)
          .select("credentialId")
          .forUpdate()
          .execute();
        const theirs = held.some((key) => key.credentialId.toString("base64url") === id);
        if (theirs && held.length <= STAFF_KEYS) {
          throw refuse("WRONG_STEP", "id", "Staff keep two passkeys. Add another one first.");
        }
      }
      const gone = await trx
        .deleteFrom("passkey")
        .where("credentialId", "=", Buffer.from(id, "base64url"))
        .where("accountId", "=", person.id)
        .returning("accountId")
        .executeTakeFirst();
      if (!gone) throw new AppError("NOT_FOUND");
      await recordSecurity(trx, request, "passkey_removed", person.id);
    });
    return reply.status(204).send();
  });

  app.post("/auth/passkey-sessions/new", async (request) => {
    await limit(db, `passkey:${addressOf(request)}`, settings.codes.perAddress * 5, 3600);
    const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
    await keep(db, options.challenge, null);
    return options;
  });

  /** Checks the answer of a passkey and says whose it is. The owner is null in a question asked before sign-in. */
  async function proven(given: unknown, owner: string | null) {
    const body = answer.parse(given);
    const asked = await take(db, body.response.clientDataJSON);
    const key = await asSystem(() =>
      db
        .selectFrom("passkey")
        .where("credentialId", "=", Buffer.from(body.id, "base64url"))
        .selectAll()
        .executeTakeFirst(),
    );
    if (asked.accountId !== owner || (owner && key && key.accountId !== owner)) throw new AppError("CODE_WRONG");
    // The browser then tells the password manager, which stops offering it.
    if (!key) throw new AppError("PASSKEY_UNKNOWN");
    const checked = await verifyAuthenticationResponse({
      response: body as unknown as AuthenticationResponseJSON,
      expectedChallenge: asked.challenge,
      expectedOrigin: env.SITE_URL,
      expectedRPID: rpID,
      credential: { id: body.id, publicKey: new Uint8Array(key.publicKey), counter: key.signCount },
    }).catch(() => null);
    if (!checked?.verified) throw new AppError("CODE_WRONG");
    const used = (trx: Trx) =>
      asSystem(() =>
        trx
          .updateTable("passkey")
          .set({ signCount: checked.authenticationInfo.newCounter, lastUsedAt: now })
          .where("credentialId", "=", key.credentialId)
          .execute(),
      );
    return { accountId: key.accountId, used };
  }

  app.post("/auth/passkey-sessions", async (request, reply) => {
    const { accountId, used } = await proven(request.body, null);
    const account = await db.transaction().execute(async (trx) => {
      await used(trx);
      return startSession(trx, request, reply, accountId, true);
    });
    return reply.status(201).send(account);
  });

  app.post("/auth/fresh/passkey/new", async (request) => {
    const person = signedIn(request);
    const keys = await db.selectFrom("passkey").where("accountId", "=", person.id).select("credentialId").execute();
    if (!keys.length) throw new AppError("NOT_FOUND");
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "required",
      allowCredentials: keys.map((key) => ({ id: key.credentialId.toString("base64url") })),
    });
    await ask(db, options.challenge, person.id);
    return options;
  });

  app.post("/auth/fresh/passkey", async (request, reply) => {
    const { used } = await proven(request.body, signedIn(request).id);
    await change(request, async (trx, person) => {
      await used(trx);
      await trx.updateTable("session").set({ freshUntil }).where("id", "=", person.sessionId).execute();
    });
    return reply.status(204).send();
  });
}
