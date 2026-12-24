import { createHmac, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, type Person, signedIn } from "../../http.ts";
import { announce } from "../../live.ts";
import { settings } from "../../settings.ts";
import {
  about,
  allowCall,
  callsOff,
  endChatCalls,
  findCall,
  finishCall,
  mayGoOn,
  ring,
  sellerAsksIdentity,
  stopOutcome,
} from "../calls.ts";
import { member, needIdentity, saveMessage } from "./shared.ts";

const IDENTITY_TEXT = {
  true: {
    en: "I take calls only from people with an identity check.",
    hi: "मैं केवल पहचान की जाँच वाले लोगों के कॉल लेता हूँ।",
  },
  false: {
    en: "An identity check is not needed to call me.",
    hi: "मुझे कॉल करने के लिए पहचान की जाँच ज़रूरी नहीं है।",
  },
};

async function askIdentity(trx: Trx, person: Person, conversationId: string, asked: boolean) {
  if ((await sellerAsksIdentity(trx, conversationId, person.id)) === asked) return;
  const body = IDENTITY_TEXT[`${asked}`][person.language === "hi" ? "hi" : "en"];
  const details = { identityForCalls: asked };
  await saveMessage(trx, person, conversationId, { id: crypto.randomUUID(), kind: "system", body, details });
}

/** The seller shows an identity card, the buyer a confirmed phone, and more only if the seller asks. */
async function needProof(trx: Trx, chat: { id: string; buyerId: string; sellerId: string }) {
  await needIdentity(trx, chat.sellerId);
  const buyer = await trx
    .selectFrom("account")
    .where("id", "=", chat.buyerId)
    .select(sql<boolean>`phone_hash is not null`.as("phone"))
    .executeTakeFirstOrThrow();
  if (!buyer.phone) throw new AppError("INCOMPLETE", { extra: { need: "phone" } });
  if (await sellerAsksIdentity(trx, chat.id, chat.sellerId)) await needIdentity(trx, chat.buyerId);
}

export function calls(app: FastifyInstance) {
  const { db } = app;

  app.put("/conversations/:id/call-permission", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { allow, identityNeeded } = z
      .object({ allow: z.boolean(), identityNeeded: z.boolean().optional() })
      .parse(request.body);
    await change(request, async (trx, person) => {
      const conversation = await member(trx, person, id);
      if (identityNeeded !== undefined) {
        if (conversation.mine) throw new AppError("NOT_ALLOWED");
        await askIdentity(trx, person, id, identityNeeded);
      }
      await trx
        .updateTable("conversation")
        .set(conversation.mine ? { buyerAllowsCalls: allow } : { sellerAllowsCalls: allow })
        .where("id", "=", id)
        .execute();
      if (!allow) await endChatCalls(trx, person.id, id);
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
    if (callsOff()) throw new AppError("SWITCHED_OFF");
    await limit(db, `call:${signedIn(request).id}`, 30, 3600);
    const saved = await change(request, async (trx, person) => {
      const conversation = await member(trx, person, id);
      const subject = {
        conversationId: id,
        liveVideoCheckId: null,
        startedBy: person.id,
        people: [conversation.buyerId, conversation.sellerId] as [string, string],
      };
      await allowCall(trx, subject);
      await needProof(trx, conversation);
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
      return ring(trx, person, subject, medium);
    });
    return reply.status(201).send(saved);
  });

  app.post("/calls/:id/:action", async (request) => {
    const { id, action } = z
      .object({ id: z.uuid(), action: z.enum(["answer", "decline", "end", "fail"]) })
      .parse(request.params);
    const saved = await change(request, async (trx, person) => {
      const call = await findCall(trx, person.id, id, true);
      const ringing = call.outcome === "ringing";
      const wrong =
        action === "fail"
          ? call.outcome !== "answered"
          : action !== "end" && (!ringing || call.startedBy === person.id);
      if (call.endedAt || wrong) throw new AppError("WRONG_STEP");
      if (action !== "answer") {
        const outcome = action === "decline" ? "declined" : action === "fail" ? "failed" : stopOutcome(call, person.id);
        return finishCall(trx, call, outcome);
      }
      if (!(await mayGoOn(trx, call))) {
        await finishCall(trx, call, stopOutcome(call, null));
        return null;
      }
      const answered = await trx
        .updateTable("callRecord")
        .set({ outcome: "answered", lastSignAt: now })
        .where("id", "=", id)
        .returning(["id", "outcome", "startedAt", "endedAt"])
        .executeTakeFirstOrThrow();
      await announce(trx, {
        type: "call.changed",
        to: call.people,
        data: { ...about(call), callId: id, outcome: "answered", ended: false },
      });
      return answered;
    });
    // Said after the end is saved, and without the reason.
    if (!saved) throw new AppError("WRONG_STEP");
    return saved;
  });

  /** A name and password for our relay, only during a call. They end by themselves. */
  app.get("/me/relay", async (request) => {
    const person = signedIn(request);
    const { callId } = z.object({ callId: z.uuid().optional() }).parse(request.query);
    await limit(db, `relay:${person.id}`, 20, 600);
    await asAccount(db, person.id, async (trx) => {
      const open = await trx
        .selectFrom("callRecord")
        .leftJoin("conversation", "conversation.id", "callRecord.conversationId")
        .leftJoin("liveVideoCheck", "liveVideoCheck.id", "callRecord.liveVideoCheckId")
        .leftJoin("offer", "offer.id", "liveVideoCheck.offerId")
        .where("callRecord.endedAt", "is", null)
        .$if(callId !== undefined, (query) => query.where("callRecord.id", "=", callId!))
        .where((eb) =>
          eb.or([
            eb("conversation.buyerId", "=", person.id),
            eb("conversation.sellerId", "=", person.id),
            eb("offer.sellerId", "=", person.id),
            eb("liveVideoCheck.reviewerId", "=", person.id),
          ]),
        )
        .select("callRecord.id")
        .orderBy("callRecord.startedAt", "desc")
        .limit(1)
        .executeTakeFirst();
      if (!open || !(await mayGoOn(trx, await findCall(trx, person.id, open.id)))) throw new AppError("WRONG_STEP");
    });
    if (!env.TURN_URLS.length || !env.TURN_SECRET) return { iceServers: [], relayOnly: false };
    const ends = Math.floor(Date.now() / 1000) + settings.calls.relayMinutes * 60;
    const username = `${ends}:${randomBytes(6).toString("hex")}`;
    const credential = createHmac("sha1", env.TURN_SECRET).update(username).digest("base64");
    return { iceServers: [{ urls: env.TURN_URLS, username, credential }], relayOnly: true };
  });
}
