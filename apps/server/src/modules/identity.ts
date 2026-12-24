import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { decrypt, encrypt, keyedHash, newToken, same, sha256 } from "../crypto.ts";
import { asAccount, now, sql } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { change, idParam, limit, SESSION_COOKIE, signedIn } from "../http.ts";
import { CHANNELS, type Channel, DEFAULT_CHANNELS, notify, TOPICS, type Topic } from "../notify.ts";
import { sendText } from "../sms.ts";

type OwnTable = "consent" | "saved_property" | "saved_search" | "notification" | "data_request";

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

export async function identity(app: FastifyInstance) {
  const { db } = app;

  app.post("/auth/codes", async (request, reply) => {
    const body = z.object({ contact }).parse(request.body);
    const to = body.contact.value;
    const hash = keyedHash(to);
    await limit(db, `code:to:${hash.toString("hex")}`, 5, 3600);
    await limit(db, `code:from:${request.ip}`, 30, 3600);

    const code = String(randomInt(1_000_000)).padStart(6, "0");
    await db
      .insertInto("sign_in_code")
      .values({
        contact_hash: hash,
        code_hash: keyedHash(`${to}:${code}`),
        expires_at: sql`now() + interval '5 minutes'`,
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
      .updateTable("sign_in_code")
      .set((eb) => ({ attempts: eb("attempts", "+", 1) }))
      .where("id", "=", (eb) =>
        eb
          .selectFrom("sign_in_code")
          .select("id")
          .where("contact_hash", "=", hash)
          .orderBy("created_at", "desc")
          .limit(1),
      )
      .where("used_at", "is", null)
      .where("expires_at", ">", now)
      .where("attempts", "<", 5)
      .returning(["id", "code_hash"])
      .executeTakeFirst();
    if (!attempt || !same(attempt.code_hash, keyedHash(`${to}:${body.code}`))) throw new AppError("CODE_WRONG");

    const token = newToken();
    const account = await db.transaction().execute(async (trx) => {
      const column = body.contact.kind === "phone" ? "phone_hash" : "email_hash";
      let found = await trx
        .selectFrom("account")
        .where(column, "=", hash)
        .select(["id", "status", "display_name", "language"])
        .executeTakeFirst();
      const known = found !== undefined;
      if (!known && !(body.name && body.adult)) throw new AppError("DETAILS_NEEDED");

      const used = await trx
        .updateTable("sign_in_code")
        .set({ used_at: now })
        .where("id", "=", attempt.id)
        .where("used_at", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (!used) throw new AppError("CODE_WRONG");

      if (!found) {
        found = await trx
          .insertInto("account")
          .values({
            [column]: hash,
            [body.contact.kind === "phone" ? "phone_encrypted" : "email_encrypted"]: encrypt(to),
            display_name: body.name!,
            language: body.language,
            adult_confirmed_at: now,
          })
          .returning(["id", "status", "display_name", "language"])
          .executeTakeFirstOrThrow();
        await trx.insertInto("account_role").values({ account_id: found.id, role: "member" }).execute();
        await trx
          .insertInto("consent")
          .values({
            account_id: found.id,
            purpose: "service",
            notice_version: NOTICE_VERSION,
            language: body.language,
            given: true,
          })
          .execute();
      }
      if (found.status === "suspended" || found.status === "deleted") throw new AppError("ACCOUNT_CLOSED");
      if (known) await notify(trx, found.id, "security", "new_sign_in", attempt.id);
      await trx
        .insertInto("session")
        .values({
          account_id: found.id,
          token_hash: sha256(token),
          device: request.headers["user-agent"]?.slice(0, 200) ?? null,
          expires_at: sql`now() + interval '30 days'`,
        })
        .execute();
      return found;
    });

    reply.setCookie(SESSION_COOKIE, token, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: env.NODE_ENV === "production",
      maxAge: 30 * DAY,
    });
    return reply.status(201).send({ id: account.id, name: account.display_name, language: account.language });
  });

  app.get("/auth/sessions", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("session")
      .where("account_id", "=", person.id)
      .where("revoked_at", "is", null)
      .where("expires_at", ">", now)
      .select(["id", "device", "created_at"])
      .orderBy("created_at", "desc")
      .execute();
    return { items: rows.map((row) => ({ ...row, current: row.id === person.sessionId })) };
  });

  app.delete("/auth/sessions/:id", async (request, reply) => {
    const { id } = z.object({ id: z.union([z.uuid(), z.literal("current")]) }).parse(request.params);
    await change(request, async (trx, person) => {
      const target = id === "current" ? person.sessionId : id;
      const ended = await trx
        .updateTable("session")
        .set({ revoked_at: now })
        .where("id", "=", target)
        .where("account_id", "=", person.id)
        .returning("id")
        .executeTakeFirst();
      if (!ended) throw new AppError("NOT_FOUND");
    });
    if (id === "current") reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.status(204).send();
  });

  app.get("/me", async (request) => {
    const person = signedIn(request);
    const checks = await db
      .selectFrom("verification")
      .where("account_id", "=", person.id)
      .distinctOn("kind")
      .select(["kind", "result", "checked_at", "expires_at"])
      .orderBy("kind")
      .orderBy("created_at", "desc")
      .execute();
    const settings = await db
      .selectFrom("account")
      .where("id", "=", person.id)
      .select(["quiet_from", "quiet_to"])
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
        .set({ display_name: body.name, language: body.language, quiet_from: body.quietFrom, quiet_to: body.quietTo })
        .where("id", "=", person.id)
        .returning(["display_name as name", "language", "quiet_from", "quiet_to"])
        .executeTakeFirstOrThrow(),
    );
  });

  app.get("/me/consents", async (request) => {
    const person = signedIn(request);
    const rows = await db
      .selectFrom("consent")
      .where("account_id", "=", person.id)
      .distinctOn("purpose")
      .select(["purpose", "given", "recorded_at"])
      .orderBy("purpose")
      .orderBy("recorded_at", "desc")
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
        .values({ account_id: person.id, ...body, notice_version: NOTICE_VERSION, language: person.language })
        .execute(),
    );
    return reply.status(204).send();
  });

  app.get("/me/data", async (request) => {
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const account = await trx.selectFrom("account").where("id", "=", person.id).selectAll().executeTakeFirstOrThrow();
      const own = (table: OwnTable) =>
        trx.selectFrom(table).where("account_id", "=", person.id).selectAll().limit(10_000).execute();
      return {
        account: {
          id: account.id,
          name: account.display_name,
          language: account.language,
          phone: account.phone_encrypted && decrypt(account.phone_encrypted),
          email: account.email_encrypted && decrypt(account.email_encrypted),
          createdAt: account.created_at,
        },
        consents: await own("consent"),
        savedProperties: await own("saved_property"),
        savedSearches: await own("saved_search"),
        notifications: await own("notification"),
        dataRequests: await own("data_request"),
        offers: await trx.selectFrom("offer").where("seller_id", "=", person.id).selectAll().execute(),
        messages: await trx
          .selectFrom("message")
          .where("sender_id", "=", person.id)
          .select(["conversation_id", "body", "sent_at"])
          .execute(),
      };
    });
  });

  app.get("/me/notifications", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("notification")
      .where("account_id", "=", person.id)
      .where("channel", "=", "site")
      .select(["id", "topic", "template", "data", "created_at", "read_at"])
      .orderBy("created_at", "desc")
      .limit(50)
      .execute();
    return { items, unread: items.filter((item) => !item.read_at).length };
  });

  app.post("/me/notifications/read", async (request, reply) => {
    await change(request, (trx, person) =>
      trx
        .updateTable("notification")
        .set({ read_at: now })
        .where("account_id", "=", person.id)
        .where("read_at", "is", null)
        .execute(),
    );
    return reply.status(204).send();
  });

  const topicsOf = async (accountId: string) => {
    const saved = await db.selectFrom("notification_choice").where("account_id", "=", accountId).selectAll().execute();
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
        .insertInto("notification_choice")
        .values(choices.map((choice) => ({ ...choice, account_id: person.id })))
        .onConflict((conflict) =>
          conflict
            .columns(["account_id", "topic", "channel"])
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
        .insertInto("data_request")
        .values({
          account_id: person.id,
          kind: body.kind,
          details: JSON.stringify({ text: body.details }),
          due_at: sql`now() + interval '30 days'`,
        })
        .returning(["id", "due_at"])
        .executeTakeFirstOrThrow();
      if (body.kind === "delete") {
        await trx
          .updateTable("offer")
          .set({ status: "closed", closed_reason: "account deleted", updated_at: now })
          .where("seller_id", "=", person.id)
          .where("status", "in", ["draft", "checking", "live", "paused"])
          .execute();
        await trx
          .updateTable("account")
          .set({ status: "deleted", deleted_at: now })
          .where("id", "=", person.id)
          .execute();
        await trx.updateTable("session").set({ revoked_at: now }).where("account_id", "=", person.id).execute();
      }
      return row;
    });
    if (body.kind === "delete") reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.status(201).send(saved);
  });

  app.put("/me/blocks/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      if (id === person.id) throw new AppError("BAD_REQUEST");
      await trx
        .insertInto("account_block")
        .values({ blocker_id: person.id, blocked_id: id })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    });
    return reply.status(204).send();
  });

  app.delete("/me/blocks/:id", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, (trx, person) =>
      trx.deleteFrom("account_block").where("blocker_id", "=", person.id).where("blocked_id", "=", id).execute(),
    );
    return reply.status(204).send();
  });
}
