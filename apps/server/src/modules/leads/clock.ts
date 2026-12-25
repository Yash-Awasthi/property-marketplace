import { type Db, now, slowly, sql } from "../../db.ts";
import { notify } from "../../notify.ts";
import { sellerSide } from "../../office.ts";
import { settings } from "../../settings.ts";
import { moveLeads } from "./track.ts";

const BATCH = 200;

/** A note whose reminder went out is done, so it goes out once. */
async function sendReminders(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const due = await trx
      .selectFrom("leadNote")
      .innerJoin("conversation", "conversation.id", "leadNote.conversationId")
      .where("leadNote.doneAt", "is", null)
      .where("leadNote.remindAt", "<=", now)
      .select(["leadNote.id", "leadNote.authorId", "conversation.sellerId", "conversation.organisationId"])
      .orderBy("leadNote.remindAt")
      .limit(BATCH)
      .forUpdate("leadNote")
      .skipLocked()
      .execute();
    for (const note of due) {
      // Who left the office hears nothing of it any more.
      const to = (await sellerSide(trx, note)).includes(note.authorId) ? note.authorId : note.sellerId;
      await notify(trx, to, "messages", "lead_reminder", `lead:${note.id}`, { page: "leads" });
      await trx.updateTable("leadNote").set({ doneAt: now }).where("id", "=", note.id).execute();
    }
  });
}

/** Chats from before, and chats whose offer closed since. */
async function catchUp(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ id: string }>`
      (select c.id from conversation c
        where not exists (select 1 from lead l where l.conversation_id = c.id) limit ${BATCH})
      union all
      (select l.conversation_id from lead l join conversation c on c.id = l.conversation_id
        join offer o on o.id = c.offer_id
        where o.status = 'closed' and l.state <> 'closed' and not l.by_hand limit ${BATCH})`.execute(trx);
    await moveLeads(
      trx,
      rows.map((row) => row.id),
    );
  });
}

export async function remindLeads(db: Db): Promise<void> {
  await sendReminders(db);
  await catchUp(db);
}

/**
 * How long buyers waited for a first answer of each seller, over the chats that began in the last days.
 * A chat that is still young and unanswered does not count against the seller yet.
 */
export async function countAnswers(db: Db): Promise<void> {
  const { days, goodMinutes } = settings.answers;
  await slowly(
    db,
    async (trx) => {
      await sql`
        with firsts as (
          select c.seller_id, f.sent_at as asked,
            (select min(m.sent_at) from message m where m.conversation_id = c.id
              and m.sender_id <> c.buyer_id and m.kind <> 'system') as answered
          from conversation c join message f on f.conversation_id = c.id and f.sequence = 1
          where f.sender_id = c.buyer_id and f.sent_at > now() - make_interval(days => ${days})
        )
        insert into seller_answer (account_id, first_messages, answered, middle_minutes, counted_at)
        select seller_id, count(*), count(answered),
          round(percentile_cont(0.5) within group (order by extract(epoch from answered - asked) / 60)
            filter (where answered is not null)),
          now()
        from firsts
        where answered is not null or asked < now() - make_interval(mins => ${goodMinutes})
        group by seller_id
        on conflict (account_id) do update set first_messages = excluded.first_messages,
          answered = excluded.answered, middle_minutes = excluded.middle_minutes, counted_at = excluded.counted_at`.execute(
        trx,
      );
      await sql`delete from seller_answer where counted_at < now()`.execute(trx);
    },
    300,
  );
}
