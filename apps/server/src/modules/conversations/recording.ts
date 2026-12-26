import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, limit, signedIn } from "../../http.ts";
import { announce } from "../../live.ts";
import { settings } from "../../settings.ts";
import { findCall, mayGoOn } from "../calls.ts";
import { member, saveMessage } from "./shared.ts";

export function recording(app: FastifyInstance) {
  /** Recording starts only when both have agreed, and stops as soon as one withdraws. */
  app.put("/calls/:id/recording-consent", async (request) => {
    const { id } = idParam.parse(request.params);
    const { agree } = z.object({ agree: z.boolean() }).parse(request.body);
    // Each answer is a message in the chat. Taking back a yes must work also for whoever has just written a lot.
    const { id: by } = signedIn(request);
    if (agree) await limit(app.db, `message:${by}`, settings.messagesPerMinute, 60);
    else await limit(app.db, `recording-off:${by}`, settings.messagesPerMinute * 4, 60);
    return change(request, async (trx, person) => {
      const call = await findCall(trx, person.id, id, true);
      // No video of a land check is kept.
      if (!call.conversationId) throw new AppError("NOT_FOUND");
      const conversation = await member(trx, person, call.conversationId);
      if (call.outcome !== "answered" || call.endedAt || !(await mayGoOn(trx, call))) throw new AppError("WRONG_STEP");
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
}
