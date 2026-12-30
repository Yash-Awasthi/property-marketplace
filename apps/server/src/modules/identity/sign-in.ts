import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { encrypt, keyedHash } from "../../crypto.ts";
import { lock, now } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { limit } from "../../http.ts";
import { addressOf, count, today, untilMidnight } from "../../limits.ts";
import { notify } from "../../notify.ts";
import { recordSecurity } from "../../security.ts";
import { NOTICE_VERSION, settings } from "../../settings.ts";
import { canReach, lastText, smsToo } from "../../sms.ts";
import { knownTo, sendCode, tryCode, useCode, weigh } from "./codes.ts";
import { checkName } from "./profile.ts";
import { accountOf, contact, language, refuseBanned, startSession } from "./shared.ts";

export function signIn(app: FastifyInstance) {
  const { db } = app;

  // Never opens by itself: production also refuses to start with this switch on.
  if (env.DEV_INBOX === "on" && env.NODE_ENV !== "production") {
    app.get("/dev/last-text", async (request) => {
      const { to } = z.object({ to: contact }).parse(request.query);
      return { text: lastText(to.value) ?? null };
    });
  }

  app.post("/auth/codes", async (request, reply) => {
    const body = z.object({ contact, by: z.literal("sms").optional() }).parse(request.body);
    const { kind, value: to } = body.contact;
    if (!canReach(to)) throw new AppError(kind === "phone" ? "NO_SMS" : "NO_EMAIL");
    const known = () => db.transaction().execute((trx) => accountOf(trx, to));
    await weigh(db, request, to, async () => !(await known()));
    const way = await sendCode(db, request, reply, "sign_in", body.contact, body.by);
    return reply.status(202).send({ sent: true, by: way, smsToo: smsToo(to, way) });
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
    await limit(db, `signin:from:${addressOf(request)}`, settings.codes.perAddress * 5, 3600);

    // Too many wrong codes close this way in until midnight, for browsers that are new to the account.
    const { account: owner, ours } = await knownTo(db, request, to);
    const guesses = `code:wrong:${hash.toString("hex")}:${today()}`;
    if (!ours) {
      const { hits, wait } = await count(db, guesses, untilMidnight(), 0);
      if (hits >= settings.codes.wrongPerDay) throw new AppError("TOO_MANY", { extra: { retryAfter: wait } });
    }
    const missed = async () => {
      if (ours) return;
      const { hits } = await count(db, guesses, untilMidnight());
      if (hits !== settings.codes.wrongPerDay || !owner) return;
      const once = `code-guesses:${today()}`;
      await db.transaction().execute((trx) => notify(trx, owner, "security", "code_guessing", once));
    };

    const code = await tryCode(db, request, "sign_in", to, body.code, missed);
    if (!code) {
      await recordSecurity(db, request, "code_wrong", owner, { by: body.contact.kind });
      throw new AppError("CODE_WRONG");
    }

    const account = await asSystem(() =>
      db.transaction().execute(async (trx) => {
        const column = body.contact.kind === "phone" ? "phoneHash" : "emailHash";
        // Two sign-ups with one number at once: the second finds the account of the first.
        await lock(trx, `contact|${hash.toString("hex")}`);
        const found = await accountOf(trx, to);
        if (!found) await refuseBanned(trx, to);
        if (!found && !(body.name && body.adult)) throw new AppError("DETAILS_NEEDED");
        if (!found) checkName("name", body.name!);

        await useCode(trx, code);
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
      }),
    );
    return reply.status(201).send(account);
  });
}
