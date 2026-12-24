import { createHmac, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { newToken, sha256 } from "../crypto.ts";
import { asAccount, lock, now, sql, type Trx } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { change, idParam, limit, type Person, signedIn } from "../http.ts";
import { enqueue } from "../jobs.ts";
import { announce } from "../live.ts";
import { notify } from "../notify.ts";
import { settings } from "../settings.ts";
import { warningFor } from "../words.ts";

/** Loads a conversation the person belongs to. Row rules hide every other one. */
async function member(trx: Trx, person: Person, id: string) {
  const row = await trx.selectFrom("conversation").where("id", "=", id).selectAll().executeTakeFirst();
  if (!row || (row.buyerId !== person.id && row.sellerId !== person.id)) throw new AppError("NOT_FOUND");
  const mine = row.buyerId === person.id;
  return { ...row, mine, otherId: mine ? row.sellerId : row.buyerId };
}

async function refuseBlocked(trx: Trx, a: string, b: string) {
  const row = await trx
    .selectFrom("accountBlock")
    .where((eb) =>
      eb.or([
        eb.and([eb("blockerId", "=", a), eb("blockedId", "=", b)]),
        eb.and([eb("blockerId", "=", b), eb("blockedId", "=", a)]),
      ]),
    )
    .select("blockerId")
    .limit(1)
    .executeTakeFirst();
  if (row) throw new AppError("BLOCKED");
}

/** Calls and visits need an identity check from both sides. */
async function needIdentity(trx: Trx, ...accounts: string[]) {
  const rows = await trx
    .selectFrom("verification")
    .where("accountId", "in", accounts)
    .where("kind", "=", "identity")
    .where("result", "=", "passed")
    .where((eb) => eb.or([eb("expiresAt", "is", null), eb("expiresAt", ">", now)]))
    .select("accountId")
    .distinct()
    .execute();
  if (rows.length !== new Set(accounts).size) throw new AppError("IDENTITY_NEEDED");
}

export interface NewMessage {
  id: string;
  body: string;
  kind?: "text" | "visit" | "system";
  documentId?: string;
  details?: Record<string, unknown>;
}

/**
 * Saves one message. The browser makes the id, so sending again after a lost
 * connection finds the first copy and changes nothing.
 */
export async function saveMessage(trx: Trx, person: Person, conversationId: string, message: NewMessage) {
  const conversation = await member(trx, person, conversationId);
  await refuseBlocked(trx, person.id, conversation.otherId);
  await lock(trx, `message|${message.id}`);
  const earlier = await trx
    .selectFrom("message")
    .where("id", "=", message.id)
    .select(["conversationId", "senderId", "sequence", "sentAt", "warning"])
    .executeTakeFirst();
  if (earlier) {
    if (earlier.conversationId !== conversationId || earlier.senderId !== person.id) throw new AppError("KEY_REUSED");
    return { id: message.id, sequence: earlier.sequence, sentAt: earlier.sentAt, warning: earlier.warning };
  }
  if (conversation.closedAt) throw new AppError("WRONG_STEP");
  if (message.documentId) {
    const file = await trx
      .selectFrom("document")
      .where("id", "=", message.documentId)
      .where("accountId", "=", person.id)
      .where("kind", "=", "chat")
      .where("state", "in", ["checking", "ready"])
      .select("id")
      .executeTakeFirst();
    if (!file) throw new AppError("NOT_FOUND");
  }
  // The row lock taken here gives both people the same order.
  const { rows } = await sql<{ sequence: number }>`select next_message(${conversationId}::uuid) as sequence`.execute(
    trx,
  );
  const { sequence } = rows[0]!;
  const saved = await trx
    .insertInto("message")
    .values({
      conversationId,
      sequence,
      id: message.id,
      senderId: person.id,
      kind: message.kind ?? (message.documentId ? "document" : "text"),
      body: message.body,
      warning: message.kind ? null : message.documentId ? "file" : warningFor(message.body),
      details: JSON.stringify(message.documentId ? { documentId: message.documentId } : (message.details ?? {})),
    })
    .returning(["id", "sequence", "sentAt", "warning"])
    .executeTakeFirstOrThrow();
  await announce(trx, {
    type: "message.new",
    to: [conversation.buyerId, conversation.sellerId],
    data: { conversationId, sequence },
  });
  await enqueue(trx, "message.notify", { conversationId, sequence });
  return saved;
}

export const messageInput = z.strictObject({
  id: z.uuid(),
  /** With a file, this is its name. */
  body: z.string().trim().min(1).max(4000),
  documentId: z.uuid().optional(),
});

export async function readMessages(trx: Trx, person: Person, conversationId: string, after: number, before?: number) {
  await member(trx, person, conversationId);
  const rows = await trx
    .selectFrom("message")
    .where("conversationId", "=", conversationId)
    .where("sequence", ">", after)
    .$if(before !== undefined, (query) => query.where("sequence", "<", before!))
    .select(["id", "sequence", "senderId", "kind", "body", "warning", "details", "sentAt"])
    .orderBy("sequence", after > 0 ? "asc" : "desc")
    .limit(50)
    .execute();
  return after > 0 ? rows : rows.reverse();
}

export async function markRead(trx: Trx, person: Person, conversationId: string, sequence: number) {
  const conversation = await member(trx, person, conversationId);
  const to = Math.min(sequence, conversation.lastSequence);
  await trx
    .updateTable("conversation")
    .set(
      conversation.mine
        ? { buyerReadTo: sql`greatest(buyer_read_to, ${to})` }
        : { sellerReadTo: sql`greatest(seller_read_to, ${to})` },
    )
    .where("id", "=", conversationId)
    .execute();
  await announce(trx, {
    type: "conversation.read",
    to: [conversation.otherId],
    data: { conversationId, readTo: to },
  });
}

export async function conversations(app: FastifyInstance) {
  const { db } = app;

  app.post("/offers/:id/conversations", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z.object({ message: messageInput }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("offer.id", "=", id)
        .where("offer.status", "=", "live")
        .select(["offer.sellerId", "property.status as propertyStatus"])
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      if (offer.sellerId === person.id) throw new AppError("BAD_REQUEST");
      await refuseBlocked(trx, person.id, offer.sellerId);
      const existing = await trx
        .selectFrom("conversation")
        .where("offerId", "=", id)
        .where("buyerId", "=", person.id)
        .select("id")
        .executeTakeFirst();
      let conversationId = existing?.id;
      if (!conversationId) {
        if (offer.propertyStatus === "frozen") throw new AppError("FROZEN");
        await lock(trx, `starts|${person.id}`);
        const { today, young } = await trx
          .selectFrom("account")
          .where("id", "=", person.id)
          .select([
            sql<number>`(select count(*) from conversation where buyer_id = ${person.id} and created_at > now() - interval '1 day')`.as(
              "today",
            ),
            sql<boolean>`created_at > now() - make_interval(hours => ${settings.newAccountHours})`.as("young"),
          ])
          .executeTakeFirstOrThrow();
        if (today >= (young ? settings.newAccountConversations : settings.conversationsPerDay)) {
          throw new AppError("TOO_MANY", { extra: { retryAfter: 86_400 } });
        }
        const made = await trx
          .insertInto("conversation")
          .values({ offerId: id, buyerId: person.id, sellerId: offer.sellerId })
          .onConflict((conflict) => conflict.doNothing())
          .returning("id")
          .executeTakeFirst();
        conversationId =
          made?.id ??
          (
            await trx
              .selectFrom("conversation")
              .where("offerId", "=", id)
              .where("buyerId", "=", person.id)
              .select("id")
              .executeTakeFirstOrThrow()
          ).id;
        if (made) {
          await trx
            .insertInto("offerDay")
            .values({ offerId: id, contacts: 1 })
            .onConflict((conflict) =>
              conflict.columns(["offerId", "day"]).doUpdateSet({ contacts: sql`offer_day.contacts + 1` }),
            )
            .execute();
        }
      }
      const message = await saveMessage(trx, person, conversationId, body.message);
      return { id: conversationId, message };
    });
    return reply.status(201).send(saved);
  });

  const summary = (trx: Trx, person: Person) =>
    trx
      .selectFrom("conversation")
      .innerJoin("offer", "offer.id", "conversation.offerId")
      .innerJoin("property", "property.id", "offer.propertyId")
      .innerJoin("account as buyer", "buyer.id", "conversation.buyerId")
      .innerJoin("account as seller", "seller.id", "conversation.sellerId")
      .where((eb) => eb.or([eb("conversation.buyerId", "=", person.id), eb("conversation.sellerId", "=", person.id)]))
      .select((eb) => [
        "conversation.id",
        "conversation.offerId",
        "conversation.buyerId",
        "conversation.sellerId",
        "conversation.lastSequence",
        "conversation.buyerReadTo",
        "conversation.sellerReadTo",
        "conversation.buyerAllowsCalls",
        "conversation.sellerAllowsCalls",
        "offer.propertyId",
        "offer.intent",
        "offer.pricePaise",
        "offer.status as offerStatus",
        "property.typedAddress",
        "property.status as propertyStatus",
        "buyer.displayName as buyerName",
        "seller.displayName as sellerName",
        sql<{ body: string; senderId: string; sentAt: string; kind: string } | null>`(
          select json_build_object('body', left(m.body, 120), 'senderId', m.sender_id, 'sentAt', m.sent_at, 'kind', m.kind)
          from message m where m.conversation_id = ${eb.ref("conversation.id")} order by m.sequence desc limit 1
        )`.as("last"),
        sql<boolean>`exists (select 1 from account_block b
          where b.blocker_id = ${person.id} and b.blocked_id in (${eb.ref("conversation.buyerId")}, ${eb.ref("conversation.sellerId")}))`.as(
          "blocked",
        ),
      ]);

  app.get("/conversations", async (request) => {
    const person = signedIn(request);
    const items = await asAccount(db, person.id, (trx) =>
      summary(trx, person)
        .orderBy(sql`(select max(sent_at) from message m where m.conversation_id = conversation.id)`, "desc")
        .limit(100)
        .execute(),
    );
    return { items };
  });

  app.get("/conversations/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return asAccount(db, person.id, async (trx) => {
      const row = await summary(trx, person).where("conversation.id", "=", id).executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      const visits = await trx
        .selectFrom("visit")
        .where("conversationId", "=", id)
        .select(["id", "startsAt", "status", "proposedBy"])
        .orderBy("startsAt", "desc")
        .limit(10)
        .execute();
      // The door number is shared only once both sides have agreed to meet.
      const door = visits.some((visit) => visit.status === "confirmed")
        ? await trx.selectFrom("property").where("id", "=", row.propertyId).select("privateUnit").executeTakeFirst()
        : undefined;
      return { ...row, visits, privateUnit: door?.privateUnit ?? null };
    });
  });

  app.get("/conversations/:id/messages", async (request) => {
    const { id } = idParam.parse(request.params);
    const { afterSequence, beforeSequence } = z
      .object({
        afterSequence: z.coerce.number().int().min(0).default(0),
        beforeSequence: z.coerce.number().int().positive().optional(),
      })
      .parse(request.query);
    const person = signedIn(request);
    const items = await asAccount(db, person.id, (trx) => readMessages(trx, person, id, afterSequence, beforeSequence));
    return { items };
  });

  app.post("/conversations/:id/messages", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = messageInput.parse(request.body);
    const person = signedIn(request);
    await limit(db, `message:${person.id}`, settings.messagesPerMinute, 60);
    return reply.status(201).send(await asAccount(db, person.id, (trx) => saveMessage(trx, person, id, body)));
  });

  app.put("/conversations/:id/read", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { sequence } = z.object({ sequence: z.int().min(0) }).parse(request.body);
    const person = signedIn(request);
    await asAccount(db, person.id, (trx) => markRead(trx, person, id, sequence));
    return reply.status(204).send();
  });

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
      if (!call) throw new AppError("NOT_FOUND");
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

  /** Recording starts only when both have agreed, and stops as soon as one withdraws. */
  /** A name and password for our relay that end by themselves, so nobody can keep using it. */
  app.get("/me/relay", async (request) => {
    signedIn(request);
    if (!env.TURN_URLS.length || !env.TURN_SECRET) return { iceServers: [], relayOnly: false };
    const username = `${Math.floor(Date.now() / 1000) + 4 * 3600}:${randomBytes(6).toString("hex")}`;
    const credential = createHmac("sha1", env.TURN_SECRET).update(username).digest("base64");
    return { iceServers: [{ urls: env.TURN_URLS, username, credential }], relayOnly: true };
  });

  app.put("/calls/:id/recording-consent", async (request) => {
    const { id } = idParam.parse(request.params);
    const { agree } = z.object({ agree: z.boolean() }).parse(request.body);
    return change(request, async (trx, person) => {
      const call = await trx.selectFrom("callRecord").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!call) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, call.conversationId);
      if (call.outcome !== "answered" || call.endedAt) throw new AppError("WRONG_STEP");
      const details = { callId: id, agree };
      const text = agree ? "I agree to record this call." : "I do not agree to record this call.";
      await saveMessage(trx, person, conversation.id, { id: crypto.randomUUID(), kind: "system", body: text, details });

      const latest = await trx
        .selectFrom("message")
        .where("conversationId", "=", conversation.id)
        .where(sql<boolean>`details ->> 'callId' = ${id}`)
        .distinctOn("senderId")
        .select(["senderId", "sentAt", sql<boolean>`(details ->> 'agree')::boolean`.as("agree")])
        .orderBy("senderId")
        .orderBy("sequence", "desc")
        .execute();
      const by = (account: string) => latest.find((row) => row.senderId === account && row.agree)?.sentAt;
      const [buyer, seller] = [by(conversation.buyerId), by(conversation.sellerId)];
      const both = Boolean(buyer && seller);
      if (both) {
        await trx
          .insertInto("recording")
          .values({
            callId: id,
            buyerAgreedAt: buyer!,
            sellerAgreedAt: seller!,
            startedAt: sql`clock_timestamp()`,
            deleteAfter: sql`now() + make_interval(days => ${settings.documentKeepDays})`,
          })
          .onConflict((conflict) => conflict.column("callId").doUpdateSet({ stoppedAt: null }))
          .execute();
      } else {
        await trx
          .updateTable("recording")
          .set({ stoppedAt: now })
          .where("callId", "=", id)
          .where("stoppedAt", "is", null)
          .execute();
      }
      await announce(trx, {
        type: "call.changed",
        to: [conversation.buyerId, conversation.sellerId],
        data: { conversationId: conversation.id, callId: id, recording: both },
      });
      return { recording: both };
    });
  });

  // Visits ------------------------------------------------------------------

  const visitTime = z.iso.datetime({ offset: true }).transform((value, ctx) => {
    const time = new Date(value);
    const ahead = time.getTime() - Date.now();
    if (ahead < 30 * 60_000 || ahead > 90 * 86_400_000) {
      ctx.addIssue({ code: "custom", message: "Choose a time from 30 minutes to 90 days from now" });
      return z.NEVER;
    }
    return time;
  });

  const tellVisit = async (
    trx: Trx,
    conversation: Awaited<ReturnType<typeof member>>,
    visit: { id: string; status: string },
  ) => {
    await announce(trx, {
      type: "visit.changed",
      to: [conversation.buyerId, conversation.sellerId],
      data: { conversationId: conversation.id, visitId: visit.id, status: visit.status },
    });
    await notify(
      trx,
      conversation.otherId,
      "visits",
      `visit_${visit.status}`,
      `visit:${visit.id}:${visit.status}:${Date.now()}`,
      {
        conversationId: conversation.id,
      },
    );
  };

  app.post("/conversations/:id/visits", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const { startsAt } = z.object({ startsAt: visitTime }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const conversation = await member(trx, person, id);
      await refuseBlocked(trx, person.id, conversation.otherId);
      const visit = await trx
        .insertInto("visit")
        .values({ conversationId: id, startsAt, proposedBy: person.id })
        .returning(["id", "startsAt", "status", "proposedBy"])
        .executeTakeFirstOrThrow();
      await tellVisit(trx, conversation, visit);
      return visit;
    });
    return reply.status(201).send(saved);
  });

  app.get("/me/visits", async (request) => {
    const person = signedIn(request);
    const items = await asAccount(db, person.id, (trx) =>
      trx
        .selectFrom("visit")
        .innerJoin("conversation", "conversation.id", "visit.conversationId")
        .innerJoin("offer", "offer.id", "conversation.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account as other", (join) =>
          join.on(
            "other.id",
            "=",
            sql`case when conversation.buyer_id = ${person.id} then conversation.seller_id else conversation.buyer_id end`,
          ),
        )
        .select((eb) => [
          "visit.id",
          "visit.startsAt",
          "visit.status",
          "visit.proposedBy",
          "conversation.id as conversationId",
          "property.id as propertyId",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
          "other.displayName as otherName",
          eb
            .exists(
              eb
                .selectFrom("review")
                .whereRef("review.visitId", "=", "visit.id")
                .where("review.authorId", "=", person.id)
                .select("review.id"),
            )
            .as("reviewed"),
        ])
        .orderBy("visit.startsAt", "desc")
        .limit(100)
        .execute(),
    );
    return { items };
  });

  app.post("/visits/:id/:action", async (request) => {
    const { id, action } = z
      .object({ id: z.uuid(), action: z.enum(["confirm", "change", "cancel", "complete", "no-show"]) })
      .parse(request.params);
    const body = z.object({ startsAt: visitTime.optional() }).parse(request.body ?? {});
    return change(request, async (trx, person) => {
      const visit = await trx.selectFrom("visit").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, visit.conversationId);
      const begun = visit.startsAt.getTime() < Date.now();
      const step = () => {
        if (action === "confirm") {
          // A proposal is one side's wish. Only the other side can turn it into a visit.
          return visit.status === "proposed" && visit.proposedBy !== person.id && !begun
            ? { status: "confirmed" }
            : null;
        }
        if (action === "change") {
          return ["proposed", "confirmed"].includes(visit.status) && body.startsAt
            ? { status: "proposed", startsAt: body.startsAt, proposedBy: person.id }
            : null;
        }
        if (action === "cancel")
          return ["proposed", "confirmed"].includes(visit.status) ? { status: "cancelled" } : null;
        return visit.status === "confirmed" && begun
          ? { status: action === "complete" ? "completed" : "no_show" }
          : null;
      };
      const next = step();
      if (!next) throw new AppError("WRONG_STEP");
      if (action === "confirm") {
        await refuseBlocked(trx, person.id, conversation.otherId);
        await needIdentity(trx, person.id, conversation.otherId);
      }
      const saved = await trx
        .updateTable("visit")
        .set(next)
        .where("id", "=", id)
        .returning(["id", "startsAt", "status", "proposedBy"])
        .executeTakeFirstOrThrow();
      if (action !== "confirm") await trx.deleteFrom("visitShare").where("visitId", "=", id).execute();
      await tellVisit(trx, conversation, saved);
      return saved;
    });
  });

  app.post("/visits/:id/share", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const token = newToken();
    const saved = await change(request, async (trx, person) => {
      const visit = await trx.selectFrom("visit").where("id", "=", id).selectAll().executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      await member(trx, person, visit.conversationId);
      if (visit.status !== "confirmed") throw new AppError("WRONG_STEP");
      return {
        token,
        ...(await trx
          .insertInto("visitShare")
          .values({
            visitId: id,
            accountId: person.id,
            tokenHash: sha256(token),
            expiresAt: new Date(visit.startsAt.getTime() + 3 * 3_600_000),
          })
          .returning("expiresAt")
          .executeTakeFirstOrThrow()),
      };
    });
    return reply.status(201).send(saved);
  });

  app.get("/shared-visits/:token", async (request) => {
    const { token } = z.object({ token: z.string().max(60) }).parse(request.params);
    await limit(db, `shared:${request.ip}`, 120, 3600);
    const { rows } = await sql<Record<string, unknown>>`select * from shared_visit(${sha256(token)})`.execute(db);
    if (!rows[0]) throw new AppError("NOT_FOUND");
    return rows[0];
  });

  app.post("/visits/:id/review", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ rating: z.int().min(1).max(5), body: z.string().trim().min(10).max(2000) })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const visit = await trx.selectFrom("visit").where("id", "=", id).selectAll().executeTakeFirst();
      if (!visit) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, visit.conversationId);
      if (visit.status !== "completed") throw new AppError("WRONG_STEP");
      const row = await trx
        .insertInto("review")
        .values({
          visitId: id,
          authorId: person.id,
          subjectId: conversation.otherId,
          rating: body.rating,
          body: body.body,
        })
        .onConflict((conflict) => conflict.doNothing())
        .returning(["id", "rating", "body", "createdAt"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.get("/me/reviews", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("review")
      .innerJoin("account", "account.id", "review.authorId")
      .where("review.subjectId", "=", person.id)
      .where("review.hiddenReason", "is", null)
      .select([
        "review.id",
        "review.rating",
        "review.body",
        "review.reply",
        "review.createdAt",
        "account.displayName as author",
      ])
      .orderBy("review.createdAt", "desc")
      .limit(100)
      .execute();
    return { items };
  });

  app.post("/reviews/:id/reply", async (request) => {
    const { id } = idParam.parse(request.params);
    const { reply: text } = z.object({ reply: z.string().trim().min(1).max(2000) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("review")
        .set({ reply: text })
        .where("id", "=", id)
        .where("subjectId", "=", person.id)
        .where("reply", "is", null)
        .returning(["id", "reply"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      return row;
    });
  });

  app.get("/sellers/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const account = await db
      .selectFrom("account")
      .where("id", "=", id)
      .where("status", "in", ["active", "restricted"])
      .select(["id", "displayName as name", "createdAt as since"])
      .executeTakeFirst();
    const offers = await db
      .selectFrom("offer")
      .innerJoin("property", "property.id", "offer.propertyId")
      .where("offer.sellerId", "=", id)
      .where("offer.status", "=", "live")
      .select([
        "offer.id",
        "offer.propertyId",
        "offer.intent",
        "offer.pricePaise",
        "offer.sellerRole",
        "property.type",
        "property.typedAddress",
        "property.areaSqft",
      ])
      .orderBy("offer.publishedAt", "desc")
      .limit(50)
      .execute();
    // Only people who offer something have a public page.
    if (!account || !offers.length) throw new AppError("NOT_FOUND");
    const checks = await db
      .selectFrom("verification")
      .where("accountId", "=", id)
      .where("result", "=", "passed")
      .where((eb) => eb.or([eb("expiresAt", "is", null), eb("expiresAt", ">", now)]))
      .distinctOn("kind")
      .select(["kind", "provider", "checkedAt", "expiresAt"])
      .orderBy("kind")
      .orderBy("createdAt", "desc")
      .execute();
    const reviews = await db
      .selectFrom("review")
      .innerJoin("account", "account.id", "review.authorId")
      .where("review.subjectId", "=", id)
      .where("review.hiddenReason", "is", null)
      .select([
        "review.id",
        "review.rating",
        "review.body",
        "review.reply",
        "review.createdAt",
        sql<string>`split_part(account.display_name, ' ', 1)`.as("author"),
      ])
      .orderBy("review.createdAt", "desc")
      .limit(20)
      .execute();
    return { ...account, offers, checks, reviews };
  });
}
