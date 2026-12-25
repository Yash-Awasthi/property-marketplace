import { asSystem, bySystem } from "../acting.ts";
import { chatClosedAt } from "../chat-end.ts";
import { asAccount, type Db, now, sql, type Trx } from "../db.ts";
import { AppError } from "../errors.ts";
import type { Person } from "../http.ts";
import { announce } from "../live.ts";
import { notify } from "../notify.ts";
import { REACHABLE } from "../restriction.ts";
import { settings, switches } from "../settings.ts";

/** A call belongs to a chat or to the video check of a piece of land, never to both. */
export interface Subject {
  conversationId: string | null;
  liveVideoCheckId: string | null;
  startedBy: string;
  people: [string, string];
}

export interface Call extends Subject {
  id: string;
  medium: string;
  outcome: string;
  endedAt: Date | null;
}

export type Medium = "browser_voice" | "browser_video";

export const callsOff = () => !switches.calls;

/** What an event says the call is about. */
export const about = (call: Pick<Subject, "conversationId" | "liveVideoCheckId">) =>
  call.conversationId ? { conversationId: call.conversationId } : { liveVideoCheckId: call.liveVideoCheckId };

async function checkPeople(trx: Trx, checkId: string) {
  const row = await trx
    .selectFrom("liveVideoCheck")
    .innerJoin("offer", "offer.id", "liveVideoCheck.offerId")
    .where("liveVideoCheck.id", "=", checkId)
    .select(["offer.sellerId", "liveVideoCheck.reviewerId"])
    .executeTakeFirst();
  return row?.reviewerId ? ([row.sellerId, row.reviewerId] as [string, string]) : null;
}

/** Loads a call of this person. Every other one does not exist for them. */
export async function findCall(trx: Trx, personId: string, callId: string, forUpdate = false): Promise<Call> {
  const row = await trx
    .selectFrom("callRecord")
    .where("id", "=", callId)
    .select(["id", "conversationId", "liveVideoCheckId", "startedBy", "medium", "outcome", "endedAt"])
    .$if(forUpdate, (query) => query.forUpdate())
    .executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  let people: [string, string] | null = null;
  if (row.conversationId) {
    const chat = await trx
      .selectFrom("conversation")
      .where("id", "=", row.conversationId)
      .select(["buyerId", "sellerId"])
      .executeTakeFirst();
    if (chat) people = [chat.buyerId, chat.sellerId];
  } else people = await checkPeople(trx, row.liveVideoCheckId!);
  if (!people?.includes(personId)) throw new AppError("NOT_FOUND");
  return { ...row, people };
}

/** Throws why this call may not start or go on. Asked at the start, on the answer and on each signal. */
export const allowCall = bySystem(mayRing);
async function mayRing(trx: Trx, call: Subject): Promise<void> {
  if (callsOff()) throw new AppError("SWITCHED_OFF");
  if (call.conversationId) {
    const block = await trx
      .selectFrom("accountBlock")
      .where("blockerId", "in", call.people)
      .where("blockedId", "in", call.people)
      .select("blockerId")
      .limit(1)
      .executeTakeFirst();
    if (block) throw new AppError("BLOCKED");
    const chat = await trx
      .selectFrom("conversation")
      .innerJoin("offer", "offer.id", "conversation.offerId")
      .where("conversation.id", "=", call.conversationId)
      .select([
        "conversation.buyerId",
        "conversation.buyerAllowsCalls",
        "conversation.sellerAllowsCalls",
        chatClosedAt.as("closedAt"),
        "offer.status",
      ])
      .executeTakeFirstOrThrow();
    const toBuyer = call.startedBy !== chat.buyerId;
    if (!(toBuyer ? chat.buyerAllowsCalls : chat.sellerAllowsCalls)) throw new AppError("CALLS_OFF");
    if (chat.closedAt || ["closed", "expired", "removed"].includes(chat.status)) throw new AppError("WRONG_STEP");
  } else {
    const check = await trx
      .selectFrom("liveVideoCheck")
      .where("id", "=", call.liveVideoCheckId)
      .where("result", "=", "pending")
      .where("cancelledAt", "is", null)
      .select("id")
      .executeTakeFirst();
    if (!check) throw new AppError("WRONG_STEP");
  }
  const reachable = await trx
    .selectFrom("account")
    .where("id", "in", call.people)
    .where("status", "in", REACHABLE)
    .where("deleteAfter", "is", null)
    .select("id")
    .execute();
  if (reachable.length !== 2) throw new AppError("BLOCKED");
}

export const mayGoOn = (trx: Trx, call: Subject) =>
  allowCall(trx, call).then(
    () => true,
    (error) => {
      if (error instanceof AppError) return false;
      throw error;
    },
  );

/** How an open call ends when `by` stops it, or when a rule stops it and nobody does. */
export const stopOutcome = (call: Call, by: string | null) => {
  if (call.outcome === "answered") return "ended";
  return by && by !== call.startedBy ? "declined" : "cancelled";
};

export async function finishCall(trx: Trx, call: Call, outcome: string) {
  const saved = await trx
    .updateTable("callRecord")
    .set({ outcome, endedAt: now })
    .where("id", "=", call.id)
    .where("endedAt", "is", null)
    .returning(["id", "outcome", "startedAt", "endedAt"])
    .executeTakeFirst();
  if (!saved) return null;
  await trx
    .updateTable("recording")
    .set({ stoppedAt: now })
    .where("callId", "=", call.id)
    .where("stoppedAt", "is", null)
    .execute();
  if (outcome === "missed" && call.conversationId) {
    const other = call.people.find((id) => id !== call.startedBy)!;
    await notify(trx, other, "messages", "missed_call", `call:${call.id}`, about(call));
  }
  await announce(trx, {
    type: "call.changed",
    to: call.people,
    data: { ...about(call), callId: call.id, outcome, ended: true },
  });
  return saved;
}

/** A withdrawn permission ends what is open in the chat. */
export async function endChatCalls(trx: Trx, personId: string, conversationId: string) {
  const open = await trx
    .selectFrom("callRecord")
    .where("conversationId", "=", conversationId)
    .where("endedAt", "is", null)
    .select("id")
    .execute();
  for (const { id } of open) {
    const call = await findCall(trx, personId, id, true);
    await finishCall(trx, call, stopOutcome(call, personId));
  }
}

/** After a new block. Both only see that the call ended. */
export function endCallsBetween(db: Db, blocker: string, blocked: string): Promise<void> {
  return asAccount(db, blocker, async (trx) => {
    const open = await trx
      .selectFrom("callRecord")
      .innerJoin("conversation", "conversation.id", "callRecord.conversationId")
      .where("callRecord.endedAt", "is", null)
      .where((eb) =>
        eb.or([
          eb.and([eb("conversation.buyerId", "=", blocker), eb("conversation.sellerId", "=", blocked)]),
          eb.and([eb("conversation.buyerId", "=", blocked), eb("conversation.sellerId", "=", blocker)]),
        ]),
      )
      .select("callRecord.id")
      .execute();
    for (const { id } of open) {
      const call = await findCall(trx, blocker, id, true);
      await finishCall(trx, call, stopOutcome(call, blocker));
    }
  });
}

/** Ends calls nobody answered in time, and answered calls that gave no sign of life. */
export async function endSilentCalls(db: Db): Promise<void> {
  const long = sql<Date>`now() - make_interval(secs => ${settings.calls.silentSeconds})`;
  const silent = sql<boolean>`case when outcome = 'ringing' then started_at < ${long}
    else coalesce(last_sign_at, started_at) < ${long} end`;
  const rows = await asSystem(() =>
    db
      .selectFrom("callRecord")
      .where("endedAt", "is", null)
      // An ordinary phone gives no sign here. The supplier is asked instead.
      .where("medium", "!=", "phone")
      .where(silent)
      .select(["id", "startedBy"])
      .execute(),
  );
  for (const row of rows) {
    await asAccount(db, row.startedBy, async (trx) => {
      // A sign may have come in since the list was read.
      const still = await trx
        .selectFrom("callRecord")
        .where("id", "=", row.id)
        .where("endedAt", "is", null)
        .where(silent)
        .select("id")
        .forUpdate()
        .executeTakeFirst();
      if (!still) return;
      const call = await findCall(trx, row.startedBy, row.id);
      await finishCall(trx, call, call.outcome === "ringing" ? "missed" : "failed");
    });
  }
}

export async function ring(trx: Trx, person: Person, subject: Subject, medium: Medium) {
  const made = await trx
    .insertInto("callRecord")
    .values({
      conversationId: subject.conversationId,
      liveVideoCheckId: subject.liveVideoCheckId,
      startedBy: person.id,
      outcome: "ringing",
      medium,
      lastSignAt: now,
    })
    .returning(["id", "medium", "startedAt"])
    .executeTakeFirstOrThrow();
  await announce(trx, {
    type: "call.changed",
    to: subject.people.filter((id) => id !== person.id),
    data: { ...about(subject), callId: made.id, medium, outcome: "ringing", from: person.id, name: person.name },
  });
  return made;
}

/** The video check of land. Who may ask for it and when is for the caller of this to decide. */
export async function startCheckCall(trx: Trx, person: Person, checkId: string, medium: Medium = "browser_video") {
  const people = await checkPeople(trx, checkId);
  if (!people?.includes(person.id)) throw new AppError("NOT_FOUND");
  const subject = { conversationId: null, liveVideoCheckId: checkId, startedBy: person.id, people };
  await allowCall(trx, subject);
  return ring(trx, person, subject, medium);
}

/** The seller's latest word on whether a buyer needs an identity check too. It stands in the chat for both to see. */
export async function sellerAsksIdentity(trx: Trx, conversationId: string): Promise<boolean> {
  const row = await trx
    .selectFrom("message")
    .innerJoin("conversation", "conversation.id", "message.conversationId")
    .where("conversationId", "=", conversationId)
    // Also the word of a seller who handed the chat over.
    .whereRef("senderId", "!=", "conversation.buyerId")
    .where(sql<boolean>`details ->> 'identityForCalls' is not null`)
    .select(sql<boolean>`(details ->> 'identityForCalls')::boolean`.as("asked"))
    .orderBy("sequence", "desc")
    .limit(1)
    .executeTakeFirst();
  return row?.asked ?? false;
}
