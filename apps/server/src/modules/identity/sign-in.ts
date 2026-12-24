import { randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { encrypt, keyedHash, same } from "../../crypto.ts";
import { now, sql } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { limit } from "../../http.ts";
import { recordSecurity } from "../../security.ts";
import { canReach, lastText, sendText } from "../../sms.ts";
import { accountOf, contact, language, NOTICE_VERSION, startSession } from "./shared.ts";

export function signIn(app: FastifyInstance) {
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
    if (!canReach(to)) throw new AppError(body.contact.kind === "phone" ? "NO_SMS" : "NO_EMAIL");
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
    try {
      await sendText(
        to,
        `${code} is your sign-in code. It lasts 5 minutes. Never share it with anyone.`,
        "sign_in_code",
      );
    } catch (error) {
      request.log.error({ err: error }, "code not sent");
      throw new AppError("NOT_SENT");
    }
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
    if (!attempt || !same(attempt.codeHash, keyedHash(`${to}:${body.code}`))) {
      const known = await db.transaction().execute((trx) => accountOf(trx, to));
      await recordSecurity(db, request, "code_wrong", known, { by: body.contact.kind });
      throw new AppError("CODE_WRONG");
    }

    const account = await db.transaction().execute(async (trx) => {
      const column = body.contact.kind === "phone" ? "phoneHash" : "emailHash";
      const found = await accountOf(trx, to);
      if (!found && !(body.name && body.adult)) throw new AppError("DETAILS_NEEDED");

      const used = await trx
        .updateTable("signInCode")
        .set({ usedAt: now })
        .where("id", "=", attempt.id)
        .where("usedAt", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (!used) throw new AppError("CODE_WRONG");
      if (found) return startSession(trx, request, reply, found);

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
}
