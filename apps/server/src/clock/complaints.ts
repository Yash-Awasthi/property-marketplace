import { type Db, now, sql } from "../db.ts";
import { env } from "../env.ts";
import { CATEGORIES } from "../modules/trust.ts";
import { notify } from "../notify.ts";
import { settings } from "../settings.ts";
import { sendText } from "../sms.ts";

export const URGENT = Object.entries(CATEGORIES)
  .filter(([, hours]) => hours === settings.complaint.urgentHours)
  .map(([category]) => category);

export const urgentText = (numbers: string) =>
  `${env.SITE_NAME}: urgent report ${numbers}. Due within ${settings.complaint.urgentHours} hours.`;

/**
 * Tells the person on call about new reports of the two-hour kinds. Many reports of one kind about
 * one thing are one message, and later ones add none while the first is open.
 */
async function pageUrgent(db: Db, send: typeof sendText, contact: string): Promise<void> {
  const { rows } = await sql<{ id: string; number: number; about: string; known: boolean }>`
    update complaint c set paged_at = now()
    where c.resolved_at is null and c.paged_at is null and c.urgent_lowered_by is null
      and c.category = any(${URGENT}::text[])
    returning c.id, c.number, coalesce(c.subject_id, c.id)::text || c.category as about,
      exists (
        select 1 from complaint p
        where p.subject_id = c.subject_id and p.category = c.category and p.paged_at is not null
          and p.resolved_at is null and p.id <> c.id
      ) as known`.execute(db);
  const fresh = new Map(rows.filter((row) => !row.known).map((row) => [row.about, row.number]));
  if (!fresh.size) return;
  const numbers = [...fresh.values()].map(Number).sort((a, b) => a - b);
  const more = numbers.length > 5 ? ` and ${numbers.length - 5} more` : "";
  const text = urgentText(`${numbers.slice(0, 5).join(", ")}${more}`);
  try {
    await send(contact, text, "alert");
  } catch (error) {
    // Tried again at the next turn.
    await db
      .updateTable("complaint")
      .set({ pagedAt: null })
      .where(
        "id",
        "in",
        rows.map((row) => row.id),
      )
      .execute();
    throw error;
  }
}

/** Warns every administrator when most of a legal deadline has passed, and pages for the urgent ones. */
export async function raiseLateComplaints(db: Db, send = sendText, contact = env.ALERT_CONTACT): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const late = await trx
      .updateTable("complaint")
      .set({ escalatedAt: now })
      .where("resolvedAt", "is", null)
      .where("escalatedAt", "is", null)
      .where((eb) =>
        eb.or([
          eb(now, ">=", sql<Date>`created_at + (resolve_by - created_at) * ${settings.complaint.escalateAt}::float`),
          eb.and([
            eb("acknowledgedAt", "is", null),
            eb(
              now,
              ">=",
              sql<Date>`created_at + (acknowledge_by - created_at) * ${settings.complaint.escalateAt}::float`,
            ),
          ]),
        ]),
      )
      .returning(["id", "number"])
      .execute();
    if (!late.length) return;
    const admins = await trx.selectFrom("accountRole").where("role", "=", "admin").select("accountId").execute();
    for (const { id, number } of late) {
      for (const { accountId } of admins)
        await notify(trx, accountId, "complaints", "complaint_late", `late:${id}`, { number });
    }
  });
  if (contact) await pageUrgent(db, send, contact);
}
