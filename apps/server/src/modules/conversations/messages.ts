import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asAccount, sql, type Trx } from "../../db.ts";
import { idParam, limit, type Person, signedIn } from "../../http.ts";
import { announce } from "../../live.ts";
import { sellerSide } from "../../office.ts";
import { settings } from "../../settings.ts";
import { member, messageInput, saveMessage } from "./shared.ts";

export async function readMessages(trx: Trx, person: Person, conversationId: string, after: number, before?: number) {
  await member(trx, person, conversationId);
  const rows = await trx
    .selectFrom("message")
    .innerJoin("account as sender", "sender.id", "message.senderId")
    .where("conversationId", "=", conversationId)
    .where("sequence", ">", after)
    .$if(before !== undefined, (query) => query.where("sequence", "<", before!))
    .select([
      "message.id",
      "sequence",
      "senderId",
      "sender.displayName as senderName",
      "kind",
      "body",
      "warning",
      "details",
      "sentAt",
    ])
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
    to: conversation.mine ? await sellerSide(trx, conversation) : [conversation.buyerId],
    data: { conversationId, readTo: to },
  });
}

export function messages(app: FastifyInstance) {
  const { db } = app;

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
}
