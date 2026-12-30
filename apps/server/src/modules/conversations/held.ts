import type { FastifyInstance } from "fastify";
import { asSystem } from "../../acting.ts";
import { asAccount, type Db, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, type Person, signedIn } from "../../http.ts";
import { secondLook, type Verdict } from "../../message-model.ts";
import { settings, switches } from "../../settings.ts";
import { type Hold, holdReason } from "../../words.ts";
import { member, type NewMessage, saveMessage } from "./shared.ts";

const since = (days: number) => sql<Date>`now() - make_interval(days => ${days})`;

type Reason = Hold | "model";

/** Keeps a message back. After several, a person looks at all of them. */
async function hold(trx: Trx, person: Person, conversationId: string, message: NewMessage, reason: Reason) {
  await trx
    .insertInto("heldMessage")
    .values({ id: message.id, conversationId, senderId: person.id, body: message.body, reason })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  const kept = await trx
    .selectFrom("heldMessage")
    .where("id", "=", message.id)
    .where("senderId", "=", person.id)
    .where("conversationId", "=", conversationId)
    .select("reason")
    .executeTakeFirst();
  if (!kept) throw new AppError("KEY_REUSED");
  const mine = () =>
    trx
      .selectFrom("heldMessage")
      .where("senderId", "=", person.id)
      .where("state", "=", "held")
      .where("createdAt", ">", since(settings.held.days));
  const { count } = await mine()
    .select((eb) => eb.fn.countAll<number>().as("count"))
    .executeTakeFirstOrThrow();
  if (Number(count) >= settings.held.look) {
    await trx
      .updateTable("heldMessage")
      .set({ state: "review", askedAt: now })
      .where("id", "in", mine().select("id"))
      .execute();
  }
  return { id: message.id, held: kept.reason };
}

/** Saves a message that somebody typed, or keeps it back and says why. */
export async function sendMessage(db: Db, person: Person, conversationId: string, message: NewMessage) {
  const checked = switches.holdMessages && !message.documentId;
  const verdict: Verdict = checked && !holdReason(message.body) ? await secondLook(message.body) : "allow";
  return asAccount(db, person.id, async (trx) => {
    if (!checked) return saveMessage(trx, person, conversationId, message);
    await member(trx, person, conversationId);
    const delivered = await trx.selectFrom("message").where("id", "=", message.id).select("id").executeTakeFirst();
    if (!delivered) {
      const earlier = await trx
        .selectFrom("message")
        .where("conversationId", "=", conversationId)
        .where("senderId", "=", person.id)
        .where("kind", "=", "text")
        .where("sentAt", ">", since(1))
        .orderBy("sequence", "desc")
        .limit(5)
        .select("body")
        .execute();
      const reason =
        holdReason(message.body, earlier.map((row) => row.body).reverse()) ?? (verdict === "hold" ? "model" : null);
      if (reason) return hold(trx, person, conversationId, message, reason);
    }
    const saved = await saveMessage(trx, person, conversationId, message);
    if (verdict === "unsure") await sample(trx, person, conversationId, message);
    return saved;
  });
}

/** A delivered message that the model could not judge, for a person to look at. */
export async function sample(trx: Trx, person: Person, conversationId: string, message: NewMessage) {
  await trx
    .insertInto("heldMessage")
    .values({
      id: message.id,
      conversationId,
      senderId: person.id,
      body: message.body,
      reason: "unsure",
      state: "sample",
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}

/** The first message opens the chat, so it is refused and not kept. The person corrects it where they typed it. */
export async function refuseHeld(body: string): Promise<Verdict> {
  if (!switches.holdMessages) return "allow";
  const reason = holdReason(body);
  const verdict = reason ? "hold" : await secondLook(body);
  if (verdict !== "hold") return verdict;
  const contact = reason === "contact";
  throw new AppError("BAD_REQUEST", {
    fields: { message: contact ? "Leave out phone numbers, emails and links" : "Keep to the property shown here" },
    problems: { message: { code: contact ? "contact_in_text" : "stay_here" } },
  });
}

/** Delivers what a reviewer released, as its sender. False when the chat ended or one of the two blocked the other. */
export async function deliver(db: Db, row: { id: string; conversationId: string; senderId: string; body: string }) {
  try {
    await asAccount(db, row.senderId, (trx) =>
      saveMessage(trx, { id: row.senderId } as Person, row.conversationId, { id: row.id, body: row.body }),
    );
    return true;
  } catch (error) {
    if (error instanceof AppError) return false;
    throw error;
  }
}

/** Several confirmed cases since the last lifted restriction make a case about the person. */
export async function countConfirmed(trx: Trx, senderId: string) {
  await asSystem(() =>
    sql`with found as (
        select count(*)::int as n from held_message where sender_id = ${senderId} and state = 'confirmed'
          and decided_at > coalesce((select max(recorded_at) from audit_event
            where subject_type = 'account' and subject_id = ${senderId} and action = 'account.restore'), '-infinity'))
      insert into fraud_signal (kind, account_id, details, fingerprint)
      select 'contact_sharing', ${senderId}::uuid, jsonb_build_object('messages', n),
        'contact_sharing|' || ${senderId}::text || '|' || to_char(now(), 'IYYY-IW')
      from found where n >= ${settings.held.confirmed} on conflict (fingerprint) do nothing`.execute(trx),
  );
}

export function heldMessages(app: FastifyInstance) {
  app.get("/conversations/:id/held", async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    return asAccount(app.db, person.id, async (trx) => {
      await member(trx, person, id);
      const items = await trx
        .selectFrom("heldMessage")
        .where("conversationId", "=", id)
        .where("senderId", "=", person.id)
        .where("state", "in", ["held", "review", "confirmed"])
        .where("createdAt", ">", since(settings.held.days))
        .select(["id", "body", "reason", "state", "createdAt"])
        .orderBy("createdAt", "desc")
        .limit(10)
        .execute();
      return { items: items.reverse() };
    });
  });

  app.post("/me/held-messages/:id/review", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const asked = await trx
        .updateTable("heldMessage")
        .set({ state: "review", askedAt: now })
        .where("id", "=", id)
        .where("senderId", "=", person.id)
        .where("state", "=", "held")
        .returning("state")
        .executeTakeFirst();
      if (!asked) throw new AppError("WRONG_STEP");
      return asked;
    });
  });
}
