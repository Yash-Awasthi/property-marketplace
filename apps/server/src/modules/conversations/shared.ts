import { z } from "zod";
import { lock, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import type { Person } from "../../http.ts";
import { enqueue } from "../../jobs.ts";
import { announce } from "../../live.ts";
import { settings } from "../../settings.ts";
import { warningFor } from "../../words.ts";

/** Loads a conversation the person belongs to. Row rules hide every other one. */
export async function member(trx: Trx, person: Person, id: string) {
  const row = await trx.selectFrom("conversation").where("id", "=", id).selectAll().executeTakeFirst();
  if (!row || (row.buyerId !== person.id && row.sellerId !== person.id)) throw new AppError("NOT_FOUND");
  const mine = row.buyerId === person.id;
  return { ...row, mine, otherId: mine ? row.sellerId : row.buyerId };
}

const quietSince = sql`coalesce(conversation.last_message_at, conversation.created_at)`;
const quietTime = sql`make_interval(days => ${settings.chatCloseDays})`;

/**
 * When a chat was closed, or null. Needs `conversation` and `offer` in the query.
 * Worked out on reading, so an offer that comes back opens its chats again.
 */
export const chatClosedAt = sql<Date | null>`coalesce(conversation.closed_at,
  case when offer.status in ('closed', 'expired', 'removed') and ${quietSince} < now() - ${quietTime}
  then ${quietSince} + ${quietTime} end)`;

export async function refuseBlocked(trx: Trx, a: string, b: string) {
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
export async function needIdentity(trx: Trx, ...accounts: string[]) {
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
  const { closedAt } = await trx
    .selectFrom("conversation")
    .innerJoin("offer", "offer.id", "conversation.offerId")
    .where("conversation.id", "=", conversationId)
    .select(chatClosedAt.as("closedAt"))
    .executeTakeFirstOrThrow();
  if (closedAt) throw new AppError("WRONG_STEP");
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
