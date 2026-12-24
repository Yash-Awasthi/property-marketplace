import { randomInt } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { decrypt, encrypt, keyedHash, newToken, same, sha256 } from "../crypto.ts";
import { asAccount, now, sql, type Trx } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { change, idParam, languageOf, limit, SESSION_COOKIE, signedIn } from "../http.ts";
import { announce } from "../live.ts";
import { CHANNELS, type Channel, DEFAULT_CHANNELS, notify, TOPICS, type Topic } from "../notify.ts";
import { lastText, sendText } from "../sms.ts";
import { noticeText } from "../templates.ts";

type OwnTable = "consent" | "savedProperty" | "savedSearch" | "notification" | "dataRequest";

export const contact = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (value.includes("@")) {
      const email = z.email().safeParse(value.toLowerCase());
      if (email.success) return { kind: "email" as const, value: email.data };
    } else {
      const digits = value.replace(/[\s()-]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0)/, "");
      if (/^[6-9]\d{9}$/.test(digits)) return { kind: "phone" as const, value: `+91${digits}` };
    }
    ctx.addIssue({ code: "custom", message: "Enter a 10-digit Indian mobile number or an email address" });
    return z.NEVER;
  });

const language = z.enum(["hi", "en"]);
export const PURPOSES = ["service", "alerts", "marketing"] as const;
const NOTICE_VERSION = "2026-12-draft";
const DAY = 86_400;

/** Opens a session and gives the browser its cookie. The database keeps only a hash of it. */
export async function startSession(
  trx: Trx,
  request: FastifyRequest,
  reply: FastifyReply,
  accountId: string,
  withPasskey = false,
) {
  const account = await trx
    .selectFrom("account")
    .where("id", "=", accountId)
    .select((eb) => [
      "id",
      "status",
      "displayName as name",
      "language",
      eb.exists(eb.selectFrom("session").where("accountId", "=", accountId).select("session.id")).as("returning"),
    ])
    .executeTakeFirstOrThrow();
  if (account.status === "suspended" || account.status === "deleted") throw new AppError("ACCOUNT_CLOSED");
  const token = newToken();
  const session = await trx
    .insertInto("session")
    .values({
      accountId,
      tokenHash: sha256(token),
      withPasskey,
      device: request.headers["user-agent"]?.slice(0, 200) ?? null,
      expiresAt: sql`now() + interval '30 days'`,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (account.returning) await notify(trx, accountId, "security", "new_sign_in", session.id);
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    maxAge: 30 * DAY,
  });
  // Readable by pages, so they know to ask for the account. It proves nothing.
  reply.setCookie("signed_in", "1", { path: "/", sameSite: "lax", maxAge: 30 * DAY });
  return { id: account.id, name: account.name, language: account.language };
}

const forget = (reply: FastifyReply) => {
  reply.clearCookie(SESSION_COOKIE, { path: "/" }).clearCookie("signed_in", { path: "/" });
};

export async function identity(app: FastifyInstance) {
  const { db } = app;

  if (env.NODE_ENV !== "production") {
    app.get("/dev/last-text", async (request) => {
      const { to } = z.object({ to: contact }).parse(request.query);
      return { text: lastText(to.value) ?? null };
    });
  }

  app.post("/auth/codes", async (request, reply) => {
    const body = z.object({ contact }).parse(request.body);
    const to = body.contact.value;
    const hash = keyedHash(to);
    await limit(db, `code:to:${hash.toString("hex")}`, 5, 3600);
    await limit(db, `code:from:${request.ip}`, 30, 3600);

    const code = String(randomInt(1_000_000)).padStart(6, "0");
    await db
      .insertInto("signInCode")
      .values({
        contactHash: hash,
        codeHash: keyedHash(`${to}:${code}`),
        expiresAt: sql`now() + interval '5 minutes'`,
      })
      .execute();
    await sendText(to, `${code} is your sign-in code. It lasts 5 minutes. Never share it with anyone.`);
    return reply.status(202).send({ sent: true });
  });

  app.post("/auth/sessions", async (request, reply) => {
    const body = z
      .object({
        contact,
        code: z.string().regex(/^\d{6}$/),
        name: z.string().trim().min(1).max(80).optional(),
        adult: z.boolean().optional(),
        language: language.default("hi"),
      })
      .parse(request.body);
    const to = body.contact.value;
    const hash = keyedHash(to);
    await limit(db, `signin:from:${request.ip}`, 60, 3600);

    // Counted outside the sign-in transaction, so a wrong try is never forgotten.
    const attempt = await db
      .updateTable("signInCode")
      .set((eb) => ({ attempts: eb("attempts", "+", 1) }))
      .where("id", "=", (eb) =>
        eb.selectFrom("signInCode").select("id").where("contactHash", "=", hash).orderBy("createdAt", "desc").limit(1),
      )
      .where("usedAt", "is", null)
      .where("expiresAt", ">", now)
      .where("attempts", "<", 5)
      .returning(["id", "codeHash"])
      .executeTakeFirst();
    if (!attempt || !same(attempt.codeHash, keyedHash(`${to}:${body.code}`))) throw new AppError("CODE_WRONG");

    const account = await db.transaction().execute(async (trx) => {
      const column = body.contact.kind === "phone" ? "phoneHash" : "emailHash";
      const found = await trx.selectFrom("account").where(column, "=", hash).select("id").executeTakeFirst();
      if (!found && !(body.name && body.adult)) throw new AppError("DETAILS_NEEDED");

      const used = await trx
        .updateTable("signInCode")
        .set({ usedAt: now })
        .where("id", "=", attempt.id)
        .where("usedAt", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (!used) throw new AppError("CODE_WRONG");
      if (found) return startSession(trx, request, reply, found.id);

      const { id } = await trx
        .insertInto("account")
        .values({
          [column]: hash,
          [body.contact.kind === "phone" ? "phoneEncrypted" : "emailEncrypted"]: encrypt(to),
          displayName: body.name!,
          language: body.language,
          adultConfirmedAt: now,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      await trx.insertInto("accountRole").values({ accountId: id, role: "member" }).execute();
      await trx
        .insertInto("consent")
        .values({
          accountId: id,
          purpose: "service",
          noticeVersion: NOTICE_VERSION,
          language: body.language,
          given: true,
        })
        .execute();
      return startSession(trx, request, reply, id);
    });
    return reply.status(201).send(account);
  });

  app.get("/auth/sessions", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("session")
      .where("accountId", "=", person.id)
      .where("revokedAt", "is", null)
      .where("expiresAt", ">", now)
      .select(["id", "device", "createdAt"])
      .orderBy("createdAt", "desc")
      .execute();
    return { items: rows.map((row) => ({ ...row, current: row.id === person.sessionId })) };
  });

  app.delete("/auth/sessions/:id", async (request, reply) => {
    const { id } = z.object({ id: z.union([z.uuid(), z.literal("current")]) }).parse(request.params);
    await change(request, async (trx, person) => {
      const target = id === "current" ? person.sessionId : id;
      const ended = await trx
        .updateTable("session")
        .set({ revokedAt: now })
        .where("id", "=", target)
        .where("accountId", "=", person.id)
        .returning("id")
        .executeTakeFirst();
      if (!ended) throw new AppError("NOT_FOUND");
      await announce(trx, { type: "session.ended", session: ended.id });
    });
    if (id === "current") forget(reply);
    return reply.status(204).send();
  });

  app.get("/me", async (request) => {
    const person = signedIn(request);
    const checks = await db
      .selectFrom("verification")
      .where("accountId", "=", person.id)
      .distinctOn("kind")
      .select(["kind", "result", "checkedAt", "expiresAt"])
      .orderBy("kind")
      .orderBy("createdAt", "desc")
      .execute();
    const settings = await db
      .selectFrom("account")
      .where("id", "=", person.id)
      .select(["quietFrom", "quietTo"])
      .executeTakeFirstOrThrow();
    return { id: person.id, name: person.name, language: person.language, roles: person.roles, checks, ...settings };
  });

  app.patch("/me", async (request) => {
    const body = z
      .object({
        name: z.string().trim().min(1).max(80),
        language,
        quietFrom: z.int().min(0).max(23),
        quietTo: z.int().min(0).max(23),
      })
      .partial()
      .strict()
      .parse(request.body);
    return change(request, (trx, person) =>
      trx
        .updateTable("account")
        .set({ displayName: body.name, language: body.language, quietFrom: body.quietFrom, quietTo: body.quietTo })
        .where("id", "=", person.id)
        .returning(["displayName as name", "language", "quietFrom", "quietTo"])
        .executeTakeFirstOrThrow(),
    );
  });

  app.get("/me/consents", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("consent")
      .where("accountId", "=", person.id)
      .distinctOn("purpose")
      .select(["purpose", "given", "recordedAt"])
      .orderBy("purpose")
      .orderBy("recordedAt", "desc")
      .execute();
    return {
      items: PURPOSES.map((purpose) => rows.find((row) => row.purpose === purpose) ?? { purpose, given: false }),
    };
  });

  app.post("/me/consents", async (request, reply) => {
    const body = z.object({ purpose: z.enum(PURPOSES), given: z.boolean() }).parse(request.body);
    await change(request, (trx, person) =>
      trx
        .insertInto("consent")
        .values({ accountId: person.id, ...body, noticeVersion: NOTICE_VERSION, language: person.language })
        .execute(),
    );
    return reply.status(204).send();
  });

  app.get("/me/data", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const account = await trx.selectFrom("account").where("id", "=", person.id).selectAll().executeTakeFirstOrThrow();
      const own = (table: OwnTable) =>
        trx.selectFrom(table).where("accountId", "=", person.id).selectAll().limit(10_000).execute();
      return {
        account: {
          id: account.id,
          name: account.displayName,
          language: account.language,
          phone: account.phoneEncrypted && decrypt(account.phoneEncrypted),
          email: account.emailEncrypted && decrypt(account.emailEncrypted),
          createdAt: account.createdAt,
        },
        consents: await own("consent"),
        savedProperties: await own("savedProperty"),
        savedSearches: await own("savedSearch"),
        notifications: await own("notification"),
        dataRequests: await own("dataRequest"),
        offers: await trx.selectFrom("offer").where("sellerId", "=", person.id).selectAll().execute(),
        messages: await trx
          .selectFrom("message")
          .where("senderId", "=", person.id)
          .select(["conversationId", "body", "sentAt"])
          .execute(),
      };
    });
  });

  app.get("/me/notifications", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("notification")
      .where("accountId", "=", person.id)
      .where("channel", "=", "site")
      .select(["id", "topic", "template", "data", "createdAt", "readAt"])
      .orderBy("createdAt", "desc")
      .limit(50)
      .execute();
    return {
      items: items.map((item) => ({ ...item, text: noticeText(item.template, languageOf(request)) })),
      unread: items.filter((item) => !item.readAt).length,
    };
  });

  app.post("/me/notifications/read", async (request, reply) => {
    await change(request, (trx, person) =>
      trx
        .updateTable("notification")
        .set({ readAt: now })
        .where("accountId", "=", person.id)
        .where("readAt", "is", null)
        .execute(),
    );
    return reply.status(204).send();
  });

  const topicsOf = async (accountId: string) => {
    const saved = await db.selectFrom("notificationChoice").where("accountId", "=", accountId).selectAll().execute();
    const on = (topic: Topic, channel: Channel) =>
      saved.find((choice) => choice.topic === topic && choice.channel === channel)?.enabled ??
      DEFAULT_CHANNELS[topic].includes(channel);
    return {
      topics: Object.fromEntries(TOPICS.map((topic) => [topic, CHANNELS.filter((channel) => on(topic, channel))])),
    };
  };

  app.get("/me/notification-choices", async (request) => topicsOf(signedIn(request).id));

  app.put("/me/notification-choices", async (request) => {
    const { choices } = z
      .object({
        choices: z
          .array(z.object({ topic: z.enum(TOPICS), channel: z.enum(CHANNELS), enabled: z.boolean() }))
          .min(1)
          .max(TOPICS.length * CHANNELS.length),
      })
      .parse(request.body);
    if (choices.some((choice) => choice.topic === "security" && choice.channel === "site" && !choice.enabled)) {
      throw new AppError("BAD_REQUEST", { fields: { security: "Security notices stay on" } });
    }
    await change(request, (trx, person) =>
      trx
        .insertInto("notificationChoice")
        .values(choices.map((choice) => ({ ...choice, accountId: person.id })))
        .onConflict((conflict) =>
          conflict
            .columns(["accountId", "topic", "channel"])
            .doUpdateSet((eb) => ({ enabled: eb.ref("excluded.enabled") })),
        )
        .execute(),
    );
    return topicsOf(signedIn(request).id);
  });

  app.post("/me/data-requests", async (request, reply) => {
    const body = z
      .object({
        kind: z.enum(["download", "correct", "delete", "nominate"]),
        details: z.string().max(2000).default(""),
      })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const row = await trx
        .insertInto("dataRequest")
        .values({
          accountId: person.id,
          kind: body.kind,
          details: JSON.stringify({ text: body.details }),
          dueAt: sql`now() + interval '30 days'`,
        })
        .returning(["id", "dueAt"])
        .executeTakeFirstOrThrow();
      if (body.kind === "delete") {
        await trx
          .updateTable("offer")
          .set({ status: "closed", closedReason: "account deleted", updatedAt: now })
          .where("sellerId", "=", person.id)
          .where("status", "in", ["draft", "checking", "live", "paused"])
          .execute();
        await trx
          .updateTable("account")
          .set({
            // The number is free to be used again. The encrypted copy stays for the year the law asks.
            status: "deleted",
            deletedAt: now,
            displayName: "Deleted user",
            phoneHash: null,
            emailHash: null,
          })
          .where("id", "=", person.id)
          .execute();
        await trx.updateTable("session").set({ revokedAt: now }).where("accountId", "=", person.id).execute();
      }
      return row;
    });
    if (body.kind === "delete") forget(reply);
    return reply.status(201).send(saved);
  });

  app.put("/me/blocks/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      if (id === person.id) throw new AppError("BAD_REQUEST");
      await trx
        .insertInto("accountBlock")
        .values({ blockerId: person.id, blockedId: id })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
    return reply.status(204).send();
  });

  app.delete("/me/blocks/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, (trx, person) =>
      trx.deleteFrom("accountBlock").where("blockerId", "=", person.id).where("blockedId", "=", id).execute(),
    );
    return reply.status(204).send();
  });
}
