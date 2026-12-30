import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, lock, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, type Person, signedIn } from "../../http.ts";
import { officeFor, sellsAs } from "../../office.ts";
import { type Cursor, cursor, exactTime, page, search } from "../../pages.ts";
import { saleWaits } from "../../sales.ts";
import { settings } from "../../settings.ts";
import { refuseHeld, sample, sendMessage } from "./held.ts";
import { chatClosedAt, messageInput, refuseBlocked, saveMessage } from "./shared.ts";

interface Filters {
  after?: Cursor;
  property?: string;
  state?: "open" | "closed";
  q?: string;
}

/**
 * The ids of one page of chats, newest message first. Buying and selling are read
 * apart, and each step past the cursor too, so that every part is a range of
 * conversation_buyer_last, conversation_seller_last or conversation_organisation.
 */
export function chatPage(personId: string, size: number, { after, property, state, q }: Filters) {
  const last = sql`conversation.last_message_at`;
  const tie = sql`conversation.id > ${after?.id}`;
  const steps = !after
    ? [sql`true`]
    : after.at === null
      ? [sql`${last} is null and ${tie}`]
      : [
          sql`${last} = ${after.at}::timestamptz and ${tie}`,
          sql`${last} < ${after.at}::timestamptz`,
          sql`${last} is null`,
        ];
  const from = property || state ? sql`conversation join offer on offer.id = conversation.offer_id` : sql`conversation`;
  const sides = [
    { mine: sql`conversation.buyer_id = ${personId}`, other: sql`conversation.seller_id` },
    { mine: sql`conversation.seller_id = ${personId}`, other: sql`conversation.buyer_id` },
    {
      mine: sql`conversation.organisation_id = (select office_for('chat'))
        and conversation.seller_id <> ${personId} and conversation.buyer_id <> ${personId}`,
      other: sql`conversation.buyer_id`,
    },
  ];
  const parts = sides.flatMap(({ mine, other }) =>
    steps.map((step) => {
      const where = [mine, step];
      if (property) where.push(sql`offer.property_id = ${property}`);
      if (state) where.push(state === "closed" ? sql`${chatClosedAt} is not null` : sql`${chatClosedAt} is null`);
      if (q) {
        where.push(sql`exists (select 1 from account
          where account.id = ${other} and strpos(lower(account.display_name), lower(${q})) > 0)`);
      }
      return sql`(select conversation.id, ${last} from ${from} where ${sql.join(where, sql` and `)}
        order by ${last} desc nulls last, conversation.id limit ${size})`;
    }),
  );
  return sql<{ id: string }>`select id from (${sql.join(parts, sql` union all `)}) found
    order by last_message_at desc nulls last, id limit ${size}`;
}

export function chats(app: FastifyInstance) {
  const { db } = app;

  app.post("/offers/:id/conversations", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const body = z.object({ message: messageInput }).parse(request.body);
    const { id: buyerId } = signedIn(request);
    // An existing chat takes the message too, so this counts with the others.
    await limit(db, `message:${buyerId}`, settings.messagesPerMinute, 60);
    const chatOf = (trx: Trx) =>
      trx
        .selectFrom("conversation")
        .where("offerId", "=", id)
        .where("buyerId", "=", buyerId)
        .select("id")
        .executeTakeFirst();
    const verdict = (await asAccount(db, buyerId, chatOf)) ? null : await refuseHeld(body.message.body);
    const { person, made, ...chat } = await change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("offer.id", "=", id)
        .where("offer.status", "=", "live")
        .select(["offer.sellerId", "offer.organisationId", "offer.propertyId", "property.status as propertyStatus"])
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      const office = offer.organisationId && (await officeFor(trx, "chat"));
      if (offer.sellerId === person.id || (office && office === offer.organisationId))
        throw new AppError("BAD_REQUEST");
      await refuseBlocked(trx, person.id, offer.sellerId);
      const existing = await chatOf(trx);
      if (existing) return { id: existing.id, person };
      if (offer.propertyStatus === "frozen" || (await saleWaits(trx, offer.propertyId))) throw new AppError("FROZEN");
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
      if (!made) return { id: (await chatOf(trx))!.id, person };
      await trx
        .insertInto("offerDay")
        .values({ offerId: id, contacts: 1 })
        .onConflict((conflict) =>
          conflict.columns(["offerId", "day"]).doUpdateSet({ contacts: sql`offer_day.contacts + 1` }),
        )
        .execute();
      const message = await saveMessage(trx, person, made.id, body.message);
      if (verdict === "unsure") await sample(trx, person, made.id, body.message);
      return { id: made.id, person, made: message };
    });
    // Outside the change, because the look at the text may wait for another server.
    const message = made ?? (await sendMessage(db, person, chat.id, body.message));
    return reply.status(201).send({ id: chat.id, message });
  });

  const listInput = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(100),
    after: cursor.optional(),
    property: z.uuid().optional(),
    state: z.enum(["open", "closed"]).optional(),
    q: search,
  });

  const summary = (trx: Trx, person: Person) =>
    trx
      .selectFrom("conversation")
      .innerJoin("offer", "offer.id", "conversation.offerId")
      .innerJoin("property", "property.id", "offer.propertyId")
      .innerJoin("account as buyer", "buyer.id", "conversation.buyerId")
      .innerJoin("account as seller", "seller.id", "conversation.sellerId")
      .where((eb) => eb.or([eb("conversation.buyerId", "=", person.id), sellsAs("conversation", person.id, "chat")]))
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
        chatClosedAt.as("closedAt"),
        "conversation.lastMessageAt",
        "buyer.displayName as buyerName",
        "seller.displayName as sellerName",
        sql<string | null>`office_name(conversation.organisation_id)`.as("office"),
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
    const { limit, ...filters } = listInput.parse(request.query);
    return asAccount(db, person.id, async (trx) => {
      const { rows } = await chatPage(person.id, limit + 1, filters).execute(trx);
      if (!rows.length) return { items: [], next: null };
      const found = await summary(trx, person)
        .select(exactTime("conversation.last_message_at").as("cursorAt"))
        .where(
          "conversation.id",
          "in",
          rows.map((row) => row.id),
        )
        .orderBy(sql`conversation.last_message_at desc nulls last`)
        .orderBy("conversation.id")
        .execute();
      return page(found, limit);
    });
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
        .select(["id", "startsAt", "status", "proposedBy", "buyerSaid", "sellerSaid"])
        .orderBy("startsAt", "desc")
        .limit(10)
        .execute();
      // The door number is shared only once both sides have agreed to meet, and for a while after the time of the visit.
      const met = await trx
        .selectFrom("visit")
        .where("conversationId", "=", id)
        .where("status", "in", ["confirmed", "completed"])
        .where("startsAt", ">", sql<Date>`now() - make_interval(days => ${settings.visits.doorNumberDays})`)
        .select("id")
        .limit(1)
        .executeTakeFirst();
      const door = met
        ? await trx.selectFrom("property").where("id", "=", row.propertyId).select("privateUnit").executeTakeFirst()
        : undefined;
      return { ...row, visits, privateUnit: door?.privateUnit ?? null };
    });
  });
}
