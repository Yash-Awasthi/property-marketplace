import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, lock, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, type Person, signedIn } from "../../http.ts";
import { settings } from "../../settings.ts";
import { messageInput, refuseBlocked, saveMessage } from "./shared.ts";

export function chats(app: FastifyInstance) {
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
}
