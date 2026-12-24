import { createHmac, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { now, sql } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import { announce } from "../../live.ts";
import { notify } from "../../notify.ts";
import { member, needIdentity, refuseBlocked } from "./shared.ts";

export function calls(app: FastifyInstance) {
  const { db } = app;

  app.put("/conversations/:id/call-permission", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { allow } = z.object({ allow: z.boolean() }).parse(request.body);
    await change(request, async (trx, person) => {
      const conversation = await member(trx, person, id);
      await trx
        .updateTable("conversation")
        .set(conversation.mine ? { buyerAllowsCalls: allow } : { sellerAllowsCalls: allow })
        .where("id", "=", id)
        .execute();
      await announce(trx, {
        type: "call.changed",
        to: [conversation.buyerId, conversation.sellerId],
        data: { conversationId: id, permission: allow, by: person.id },
      });
    });
    return reply.status(204).send();
  });

  // Calls -------------------------------------------------------------------
  // The two browsers connect directly. The server only introduces them, after checking every rule.

  app.post("/conversations/:id/calls", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { medium } = z.object({ medium: z.enum(["browser_voice", "browser_video"]) }).parse(request.body);
    await limit(db, `call:${signedIn(request).id}`, 30, 3600);
    const saved = await change(request, async (trx, person) => {
      const conversation = await member(trx, person, id);
      await refuseBlocked(trx, person.id, conversation.otherId);
      if (!(conversation.mine ? conversation.sellerAllowsCalls : conversation.buyerAllowsCalls))
        throw new AppError("CALLS_OFF");
      await needIdentity(trx, person.id, conversation.otherId);
      const other = await trx
        .selectFrom("account")
        .where("id", "=", conversation.otherId)
        .select([
          sql<boolean>`case when quiet_from = quiet_to then false
            when quiet_from < quiet_to then extract(hour from now() at time zone 'Asia/Kolkata') >= quiet_from and extract(hour from now() at time zone 'Asia/Kolkata') < quiet_to
            else extract(hour from now() at time zone 'Asia/Kolkata') >= quiet_from or extract(hour from now() at time zone 'Asia/Kolkata') < quiet_to end`.as(
            "quiet",
          ),
        ])
        .executeTakeFirstOrThrow();
      const bothAgreed = conversation.buyerAllowsCalls && conversation.sellerAllowsCalls;
      if (other.quiet && !bothAgreed) throw new AppError("QUIET_HOURS");
      const call = await trx
        .insertInto("callRecord")
        .values({ conversationId: id, startedBy: person.id, outcome: "ringing", medium })
        .returning(["id", "medium", "startedAt"])
        .executeTakeFirstOrThrow();
      await announce(trx, {
        type: "call.changed",
        to: [conversation.otherId],
        data: { conversationId: id, callId: call.id, medium, outcome: "ringing", from: person.id, name: person.name },
      });
      return call;
    });
    return reply.status(201).send(saved);
  });

  app.post("/calls/:id/:action", async (request) => {
    const { id, action } = z
      .object({ id: z.uuid(), action: z.enum(["answer", "decline", "end"]) })
      .parse(request.params);
    return change(request, async (trx, person) => {
      const call = await trx.selectFrom("callRecord").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!call?.conversationId) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, call.conversationId);
      const caller = call.startedBy === person.id;
      if (call.endedAt || (action !== "end" && (caller || call.outcome !== "ringing")))
        throw new AppError("WRONG_STEP");
      const outcome =
        action === "answer"
          ? "answered"
          : action === "decline"
            ? "declined"
            : call.outcome === "ringing"
              ? "missed"
              : call.outcome;
      const saved = await trx
        .updateTable("callRecord")
        .set({ outcome, endedAt: action === "answer" ? null : now })
        .where("id", "=", id)
        .returning(["id", "outcome", "startedAt", "endedAt"])
        .executeTakeFirstOrThrow();
      if (saved.endedAt) {
        await trx
          .updateTable("recording")
          .set({ stoppedAt: now })
          .where("callId", "=", id)
          .where("stoppedAt", "is", null)
          .execute();
      }
      if (outcome === "missed") {
        await notify(trx, conversation.otherId, "messages", "missed_call", `call:${id}`, {
          conversationId: conversation.id,
        });
      }
      await announce(trx, {
        type: "call.changed",
        to: [conversation.buyerId, conversation.sellerId],
        data: { conversationId: conversation.id, callId: id, outcome, ended: saved.endedAt !== null },
      });
      return saved;
    });
  });

  /** A name and password for our relay that end by themselves, so nobody can keep using it. */
  app.get("/me/relay", async (request) => {
    signedIn(request);
    if (!env.TURN_URLS.length || !env.TURN_SECRET) return { iceServers: [], relayOnly: false };
    const username = `${Math.floor(Date.now() / 1000) + 4 * 3600}:${randomBytes(6).toString("hex")}`;
    const credential = createHmac("sha1", env.TURN_SECRET).update(username).digest("base64");
    return { iceServers: [{ urls: env.TURN_URLS, username, credential }], relayOnly: true };
  });
}
