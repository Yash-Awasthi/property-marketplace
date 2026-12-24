import { type Db, now, sql } from "../db.ts";
import { env } from "../env.ts";
import { remove } from "../files.ts";
import { deleteOldLogs } from "../log-files.ts";
import { KEPT_FILES, settings } from "../settings.ts";
import { BATCH } from "./shared.ts";

/** Deletes what is no longer needed. Papers held for a case stay. */
export async function deleteOldData(db: Db): Promise<void> {
  await db.deleteFrom("signInCode").where("expiresAt", "<", sql<Date>`now() - interval '1 day'`).execute();
  await db.deleteFrom("requestKey").where("createdAt", "<", sql<Date>`now() - interval '7 days'`).execute();
  await db.deleteFrom("rateLimit").where("resetsAt", "<", now).execute();
  await db.deleteFrom("passkeyChallenge").where("expiresAt", "<", now).execute();
  await db.deleteFrom("visitShare").where("expiresAt", "<", now).execute();
  await db
    .deleteFrom("session")
    .where("expiresAt", "<", sql<Date>`now() - interval '1 year'`)
    .where(sql<boolean>`not is_held(account_id)`)
    .execute();

  // A paper nobody checked has no end date, so its age counts. Chat files end with their chat.
  const papers = await db
    .updateTable("document")
    .set({ state: "rejected", rejectedReason: "deleted_after_checks", deleteAfter: null })
    .where(
      sql<boolean>`coalesce(delete_after, case when kind <> 'chat' then created_at + make_interval(days => ${settings.documentKeepDays}) end) < now()`,
    )
    .where(sql<boolean>`rejected_reason is distinct from 'deleted_after_checks'`)
    .where(
      sql<boolean>`not exists (
        select 1 from offer o
        where o.id in (
          select offer_id from authority where document_id = document.id
          union select offer_id from offer_paper where document_id = document.id
        ) and (
          o.status in ('draft', 'checking', 'live', 'paused')
          or exists (select 1 from offer_event e where e.offer_id = o.id and e.recorded_at > now() - make_interval(days => ${settings.documentKeepDays}))
        )
      )`,
    )
    .where("heldForCase", "is", null)
    .where(sql<boolean>`not is_held(account_id)`)
    .returning("storageKey")
    .execute();
  for (const { storageKey } of papers) await remove(storageKey);

  const abandoned = await db
    .deleteFrom("media")
    .where("state", "=", "uploading")
    .where("createdAt", "<", sql<Date>`now() - interval '7 days'`)
    .returning("id")
    .execute();
  for (const { id } of abandoned) await remove(`incoming/${id}`);

  // The law asks for one year of records. After that nothing in the row points to a person.
  await db
    .updateTable("account")
    .set({ phoneEncrypted: null, emailEncrypted: null })
    .where("status", "=", "deleted")
    .where("deletedAt", "<", sql<Date>`now() - interval '1 year'`)
    .where((eb) => eb.or([eb("phoneEncrypted", "is not", null), eb("emailEncrypted", "is not", null)]))
    .where(sql<boolean>`not is_held(id)`)
    .execute();

  // What the seller had deleted goes now. What an order removed keeps its line, so the seller knows why.
  const { rows: evidence } = await sql<{ id: string }>`
    with free as (
      select m.id, m.rejected_reason from media m join offer o on o.id = m.offer_id
      where m.rejected_reason = any(${KEPT_FILES}::text[]) and not is_held(o.seller_id)
    ), gone as (delete from media where id in (select id from free where rejected_reason = 'kept_aside')),
    kept as (update media set rejected_reason = 'removed' where id in (select id from free where rejected_reason <> 'kept_aside'))
    select id from free`.execute(db);
  for (const { id } of evidence) await remove(`held/${id}`);

  await db
    .deleteFrom("securityEvent")
    .where("recordedAt", "<", sql<Date>`now() - interval '1 year'`)
    .where(sql<boolean>`(account_id is null or not is_held(account_id))`)
    .execute();
  if (env.LOG_DIR) await deleteOldLogs(env.LOG_DIR, env.LOG_DAYS);
}

/** Chats end one year after the last message, unless a report about them is open or recent. */
export async function deleteOldChats(db: Db): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const { rows } = await sql<{ id: string }>`
      select c.id from conversation c
      where c.last_sequence > 0 and not is_held(c.buyer_id) and not is_held(c.seller_id)
        and not exists (select 1 from message m where m.conversation_id = c.id and m.sent_at > now() - interval '1 year')
        and exists (select 1 from message m where m.conversation_id = c.id)
        and not exists (
          select 1 from complaint r where r.conversation_id = c.id
            and (r.resolved_at is null or r.resolved_at > now() - interval '1 year')
        )
      limit ${BATCH}`.execute(trx);
    if (!rows.length) return;
    const ids = rows.map((row) => row.id);
    await sql`
      update document set delete_after = now()
      where kind = 'chat' and id::text in (select details ->> 'documentId' from message where conversation_id = any(${ids}::uuid[]) and kind = 'document')`.execute(
      trx,
    );
    await trx.deleteFrom("message").where("conversationId", "in", ids).execute();
  });
}
