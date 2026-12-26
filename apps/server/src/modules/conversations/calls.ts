import { createHmac, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { asAccount, lock, now, sql, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, type Person, signedIn } from "../../http.ts";
import { announce } from "../../live.ts";
import { quietNow } from "../../notify.ts";
import { phoneNews, phones } from "../../phone-calls.ts";
import { ringNotice } from "../../senders.ts";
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
import { everyone, member, needIdentity, refuseColleague, saveMessage } from "./shared.ts";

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
  if ((await sellerAsksIdentity(trx, conversationId)) === asked) return;
  const body = IDENTITY_TEXT[`${asked}`][person.language === "hi" ? "hi" : "en"];
  const details = { identityForCalls: asked };
  await saveMessage(trx, person, conversationId, { id: crypto.randomUUID(), kind: "system", body, details });
}

/** The seller shows an identity card, the buyer a confirmed phone, and more only if the seller asks. */
export async function needProof(trx: Trx, chat: { id: string; buyerId: string; sellerId: string }) {
  await needIdentity(trx, chat.sellerId);
  const { rows } = await sql<{ phone: boolean }>`select account_has_phone(${chat.buyerId}::uuid) as phone`.execute(trx);
  if (!rows[0]?.phone) throw new AppError("PHONE_NEEDED");
  if (await sellerAsksIdentity(trx, chat.id)) await needIdentity(trx, chat.buyerId);
}

/** At night a call needs the word of both. */
async function refuseQuiet(
  trx: Trx,
  chat: { otherId: string; buyerAllowsCalls: boolean; sellerAllowsCalls: boolean },
): Promise<void> {
  const other = await trx
    .selectFrom("account")
    .where("id", "=", chat.otherId)
    .select(quietNow("account").as("quiet"))
    .executeTakeFirstOrThrow();
  if (other.quiet && !(chat.buyerAllowsCalls && chat.sellerAllowsCalls)) throw new AppError("QUIET_HOURS");
}

/** One call of a chat at a time, whether in the browser or on the phones. */
async function refuseSecond(trx: Trx, conversationId: string) {
  await lock(trx, `phone-call|${conversationId}`);
  const open = await trx
    .selectFrom("callRecord")
    .where("conversationId", "=", conversationId)
    .where("endedAt", "is", null)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (open) throw new AppError("WRONG_STEP");
}

export function calls(app: FastifyInstance) {
  const { db } = app;

  /** Not waited for: a slow notice service must not hold up the call. */
  const tellRinging = (call: Parameters<typeof ringNotice>[1]) =>
    void ringNotice(db, call).catch((err) => app.log.error({ err }, "call notice not sent"));

  app.put("/conversations/:id/call-permission", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { allow, identityNeeded } = z
      .object({ allow: z.boolean(), identityNeeded: z.boolean().optional() })
      .parse(request.body);
    // Each new word of the seller is a message in the chat.
    if (identityNeeded !== undefined) {
      await limit(db, `message:${signedIn(request).id}`, settings.messagesPerMinute, 60);
    }
    await change(request, async (trx, person) => {
      const conversation = await member(trx, person, id);
      refuseColleague(conversation);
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
        to: await everyone(trx, conversation),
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
      refuseColleague(conversation);
      const subject = {
        conversationId: id,
        liveVideoCheckId: null,
        startedBy: person.id,
        people: [conversation.buyerId, conversation.sellerId] as [string, string],
      };
      await allowCall(trx, subject);
      await needProof(trx, conversation);
      await refuseQuiet(trx, conversation);
      await refuseSecond(trx, id);
      return ring(trx, person, subject, medium);
    });
    tellRinging({ conversationId: id, from: signedIn(request).id });
    return reply.status(201).send(saved);
  });

  /** Rings the ordinary phones of both. Neither sees the number of the other. */
  app.post("/conversations/:id/phone-calls", { config: { who: "active" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    if (callsOff() || !phones.get()) throw new AppError("SWITCHED_OFF");
    const person = signedIn(request);
    const { perPerson, perDay, mostSeconds } = settings.phoneCalls;
    await limit(db, `phone-call:${person.id}`, perPerson, 86_400);
    const saved = await change(request, async (trx) => {
      const conversation = await member(trx, person, id);
      refuseColleague(conversation);
      const people = [conversation.buyerId, conversation.sellerId] as [string, string];
      await allowCall(trx, { conversationId: id, liveVideoCheckId: null, startedBy: person.id, people });
      await needProof(trx, conversation);
      await refuseQuiet(trx, conversation);
      const { rows } = await sql<{
        phone: boolean;
      }>`select account_has_phone(${people[0]}::uuid) and account_has_phone(${people[1]}::uuid) as phone`.execute(trx);
      if (!rows[0]?.phone) throw new AppError("CALLS_OFF");
      await refuseSecond(trx, id);
      // Each call costs money, so all count together, but not a request that is refused.
      await limit(trx, "phone-calls", perDay, 86_400);
      const call = await trx
        .insertInto("callRecord")
        .values({ conversationId: id, startedBy: person.id, outcome: "ringing", medium: "phone", lastSignAt: now })
        .returning(["id", "startedAt"])
        .executeTakeFirstOrThrow();
      await asSystem(() =>
        trx
          .insertInto("phoneCall")
          .values({
            callId: call.id,
            supplier: phones.get()!.name,
            // Some time for the ringing of both.
            numberEndsAt: sql<Date>`now() + make_interval(secs => ${mostSeconds + 120}::int)`,
          })
          .execute(),
      );
      return call;
    });
    return reply.status(201).send(saved);
  });

  /** How a call stands, for a page that waits for the phones to ring. */
  app.get("/calls/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    const call = await asAccount(db, person.id, (trx) => findCall(trx, person.id, id));
    return { outcome: call.outcome, ended: call.endedAt !== null };
  });

  app.register(async (app) => {
    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", { parseAs: "buffer" }, (_request, body, done) => done(null, body));
    app.post("/phone-calls/notices", { config: { who: "anyone" } }, async (request, reply) => {
      await limit(db, `phone-news:${request.ip}`, 300, 60);
      if (Buffer.isBuffer(request.body)) await phoneNews(db, request.body, request.headers);
      return reply.status(204).send();
    });
  });

  app.post("/calls/:id/:action", async (request) => {
    const { id, action } = z
      .object({ id: z.uuid(), action: z.enum(["answer", "decline", "end", "fail"]) })
      .parse(request.params);
    let unanswered: { conversationId: string; from: string; missed: true } | undefined;
    const saved = await change(request, async (trx, person) => {
      const call = await findCall(trx, person.id, id, true);
      const ringing = call.outcome === "ringing";
      const wrong =
        action === "fail"
          ? call.outcome !== "answered"
          : action !== "end" && (!ringing || call.startedBy === person.id);
      // A phone is answered on the phone. Here it can only be ended.
      if (call.endedAt || wrong || (call.medium === "phone" && action !== "end")) throw new AppError("WRONG_STEP");
      if (action !== "answer") {
        const outcome = action === "decline" ? "declined" : action === "fail" ? "failed" : stopOutcome(call, person.id);
        // The caller gave up, so the ringing notice has to give way. Nothing is recorded as missed.
        if (outcome === "cancelled" && call.conversationId && call.medium !== "phone") {
          unanswered = { conversationId: call.conversationId, from: person.id, missed: true };
        }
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
    if (unanswered) tellRinging(unanswered);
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
      const call = open && (await findCall(trx, person.id, open.id));
      if (!call || call.medium === "phone" || !(await mayGoOn(trx, call))) throw new AppError("WRONG_STEP");
    });
    if (!env.TURN_URLS.length || !env.TURN_SECRET) return { iceServers: [], relayOnly: false };
    const ends = Math.floor(Date.now() / 1000) + settings.calls.relayMinutes * 60;
    const username = `${ends}:${randomBytes(6).toString("hex")}`;
    const credential = createHmac("sha1", env.TURN_SECRET).update(username).digest("base64");
    return { iceServers: [{ urls: env.TURN_URLS, username, credential }], relayOnly: true };
  });
}
