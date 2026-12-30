import { z } from "zod";
import { bySystem } from "../../acting.ts";
import { chatClosedAt } from "../../chat-end.ts";
import { lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import type { Person } from "../../http.ts";
import { enqueue } from "../../jobs.ts";
import { announce } from "../../live.ts";
import { officeFor, sellerSide } from "../../office.ts";
import { fileName, warningFor } from "../../words.ts";
import { moveLead } from "../leads.ts";

/** Loads a conversation the person belongs to. Row rules hide every other one. */
export async function member(trx: Trx, person: Person, id: string) {
  const row = await trx.selectFrom("conversation").where("id", "=", id).selectAll().executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  const mine = row.buyerId === person.id;
  const colleague = !mine && row.sellerId !== person.id;
  // Staff with open access can read the row too, and they are no part of the chat.
  if (colleague && (!row.organisationId || row.organisationId !== (await officeFor(trx, "chat")))) {
    throw new AppError("NOT_FOUND");
  }
  /** `mine` is the buyer's side. A colleague writes for the office, but is not the seller who meets the buyer. */
  return { ...row, mine, colleague, otherId: mine ? row.sellerId : row.buyerId };
}

/** What only the two people of a chat do: calls, their recording and reviews. */
export function refuseColleague(conversation: { colleague: boolean }) {
  if (conversation.colleague) throw new AppError("NOT_ALLOWED");
}

/** Everybody who sees the chat change. */
export const everyone = async (
  trx: Trx,
  chat: { buyerId: string; sellerId: string; organisationId: string | null },
) => [chat.buyerId, ...(await sellerSide(trx, chat))];

export { chatClosedAt };

/** Nothing new begins in a chat that is over. It can still be read. */
export async function refuseClosed(trx: Trx, conversationId: string) {
  const { closedAt } = await trx
    .selectFrom("conversation")
    .innerJoin("offer", "offer.id", "conversation.offerId")
    .where("conversation.id", "=", conversationId)
    .select(chatClosedAt.as("closedAt"))
    .executeTakeFirstOrThrow();
  if (closedAt) throw new AppError("WRONG_STEP");
}

export const refuseBlocked = bySystem(stopIfBlocked);
async function stopIfBlocked(trx: Trx, a: string, b: string) {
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

/** Who blocked the seller hears nothing through a colleague either. */
export async function refuseBlockedChat(trx: Trx, person: Person, chat: Awaited<ReturnType<typeof member>>) {
  await refuseBlocked(trx, person.id, chat.otherId);
  if (chat.colleague) await refuseBlocked(trx, chat.sellerId, chat.buyerId);
}

/** Calls and visits need an identity check from both sides. */
export const needIdentity = bySystem(checkIdentity);
async function checkIdentity(trx: Trx, ...accounts: string[]) {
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
  await refuseBlockedChat(trx, person, conversation);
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
  await refuseClosed(trx, conversationId);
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
      body: message.documentId ? fileName(message.body) : message.body,
      warning: message.kind ? null : message.documentId ? "file" : warningFor(message.body),
      details: JSON.stringify(message.documentId ? { documentId: message.documentId } : (message.details ?? {})),
    })
    .returning(["id", "sequence", "sentAt", "warning"])
    .executeTakeFirstOrThrow();
  await announce(trx, {
    type: "message.new",
    to: await everyone(trx, conversation),
    data: { conversationId, sequence },
  });
  await enqueue(trx, "message.notify", { conversationId, sequence });
  if (sequence === 1 || !conversation.mine) await moveLead(trx, conversationId);
  return saved;
}

export const messageInput = z.strictObject({
  id: z.uuid(),
  /** With a file, this is its name. */
  body: z.string().trim().min(1).max(4000),
  documentId: z.uuid().optional(),
});
