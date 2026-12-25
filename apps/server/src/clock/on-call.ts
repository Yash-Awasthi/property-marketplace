import { type Db, sql } from "../db.ts";
import { env } from "../env.ts";
import { measureSystem } from "../metrics.ts";
import { mapsPerMonth, smsPerDay } from "../settings.ts";
import { sendText } from "../sms.ts";

/** One message an hour at most to the person on call, with everything that is wrong. */
export async function warnOnCall(db: Db, send = sendText, contact = env.ALERT_CONTACT): Promise<void> {
  if (!contact) return;
  const found = await measureSystem(db);
  const wrong = [
    found.jobsFailed > 0 && `${found.jobsFailed} jobs failed`,
    found.oldestJobSeconds > 600 && `jobs wait ${Math.round(found.oldestJobSeconds / 60)} minutes`,
    found.tasksLate > 0 && `${found.tasksLate} regular tasks are late`,
    found.noticesFailed > 0 && `${found.noticesFailed} notices could not be sent`,
    found.complaintsLate > 0 && `${found.complaintsLate} complaints are late`,
    found.ordersNear > 0 && `${found.ordersNear} orders are near or past their time`,
    found.incidentsNear > 0 && `${found.incidentsNear} incident reports are near or past their time`,
    found.smsToday > smsPerDay && `the ${smsPerDay} text messages of today are used up`,
    found.mapsThisMonth >= mapsPerMonth * 0.7 &&
      `${found.mapsThisMonth} of the ${mapsPerMonth} maps of this month are used`,
    env.BACKUP_DIR && (found.backupHours === null || found.backupHours > 26) && "the last backup is too old",
    found.backupFaulty > 0 && "the last backup failed or lacks files",
  ].filter(Boolean);
  if (!wrong.length) return;
  const { rows } = await sql`
      insert into system_run (name, ran_at, details) values ('alert', now(), ${JSON.stringify({ wrong })}::jsonb)
      on conflict (name) do update set ran_at = now(), details = excluded.details
      where system_run.ran_at < now() - interval '1 hour' returning name`.execute(db);
  if (!rows.length) return;
  try {
    await send(contact, `${env.SITE_NAME} needs attention: ${wrong.join(", ")}.`, "alert");
  } catch (error) {
    // Again in five minutes, not in an hour.
    await sql`update system_run set ran_at = now() - interval '55 minutes' where name = 'alert'`.execute(db);
    throw error;
  }
}
