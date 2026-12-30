import { type Db, sql } from "../db.ts";
import { env } from "../env.ts";
import { scrub } from "../log-files.ts";
import { measureSystem } from "../metrics.ts";
import { mapsPerMonth, settings, smsPerDay } from "../settings.ts";
import { sendText } from "../sms.ts";

type Found = Awaited<ReturnType<typeof measureSystem>>;

const minutes = (seconds: number) => Math.round(seconds / 60);

export const attentionText = (wrong: string) => `${env.SITE_NAME} needs attention: ${wrong}.`;

/**
 * What the person on call is told. Each has a rule of the same name in deploy/alerts.yml, with the
 * same limit, and a page in docs/operations/runbooks.md.
 */
export const ALARMS: Record<string, (found: Found) => string | false> = {
  JobsFailed: (f) => f.jobsFailed > 0 && `${f.jobsFailed} jobs failed`,
  CleanupFailing: (f) => f.cleanupFailing > 0 && `${f.cleanupFailing} removals or page renewals keep failing`,
  JobsWaiting: (f) => f.oldestJobSeconds > 600 && `jobs wait ${minutes(f.oldestJobSeconds)} minutes`,
  TasksLate: (f) => f.tasksLate > 0 && `${f.tasksLate} regular tasks are late`,
  TasksFailing: (f) => f.tasksFailing > 0 && `${f.tasksFailing} regular tasks keep failing`,
  ProcessSilent: (f) => f.silentProcesses > 0 && `${f.silentProcesses} programs stopped reporting`,
  NoticesFailed: (f) => f.noticesFailed > 0 && `${f.noticesFailed} notices could not be sent`,
  ComplaintsLate: (f) => f.complaintsLate > 0 && `${f.complaintsLate} complaints are late`,
  OrdersNear: (f) => f.ordersNear > 0 && `${f.ordersNear} orders are near or past their time`,
  IncidentsNear: (f) => f.incidentsNear > 0 && `${f.incidentsNear} incident reports are near or past their time`,
  SmsStopped: (f) =>
    (f.smsCodesToday > f.smsCodesLimit && "the sign-in codes of today are used up") ||
    (f.smsToday > smsPerDay && `the ${smsPerDay} text messages of today are used up`),
  SmsNear: (f) =>
    (f.smsCodesToday >= f.smsCodesLimit * 0.7 &&
      `${f.smsCodesToday} of the ${f.smsCodesLimit} sign-in codes of today are used`) ||
    (f.smsToday >= smsPerDay * 0.7 && `${f.smsToday} of the ${smsPerDay} text messages of today are used`),
  MapsBudget: (f) =>
    f.mapsThisMonth >= mapsPerMonth * 0.7 && `${f.mapsThisMonth} of the ${mapsPerMonth} maps of this month are used`,
  BackupMissing: (f) =>
    !!env.BACKUP_DIR && (f.backupHours === null || f.backupHours > 26) && "the last backup is too old",
  BackupFaulty: (f) => f.backupFaulty > 0 && "the last backup failed or lacks files",
  DatabaseLogCopyLate: (f) =>
    (f.logCopySeconds ?? 0) > 600 && `the database log was last copied ${minutes(f.logCopySeconds!)} minutes ago`,
  SearchRowsLate: (f) =>
    f.searchLateSeconds > settings.searchRows.lateSeconds &&
    `the search is ${Math.round(f.searchLateSeconds)} seconds behind`,
  SearchRowsDifferent: (f) => f.searchRowsDifferent > 0 && `${f.searchRowsDifferent} search rows were wrong`,
  FilesWithoutRow: (f) => f.filesWithoutRow > 0 && `${f.filesWithoutRow} stored files have no row`,
  FilesStuck: (f) => f.filesStuck > 0 && `${f.filesStuck} uploaded files are not processed`,
  PicturesWaiting: (f) => f.picturesWaitingHours > 24 && "pictures wait more than a day for a person",
  CaseWaiting: (f) => {
    const late = Object.keys(f.oldestCaseHours).filter((queue) => f.oldestCaseHours[queue]! > 24);
    return late.length > 0 && `cases wait more than a day in ${late.join(" and ")}`;
  },
  UrgentReportWaiting: (f) => f.urgentReportHours > 1 && "an urgent report waits more than an hour",
  OffersOverdue: (f) => f.offersOverdue > 0 && `${f.offersOverdue} offers were not asked about or paused`,
  SavedSearchesLate: (f) => f.savedSearchesLate > 0 && `${f.savedSearchesLate} saved searches are late`,
  CleaningStuck: (f) => f.cleaningStayed >= 3 && "the cleaning of old rows stays at one table",
  DiskFull: (f) =>
    f.diskFreeShare !== null &&
    f.diskFreeShare < settings.freeDiskShare &&
    `a disk has only ${Math.round(f.diskFreeShare * 100)}% free`,
  DatabaseConnections: (f) =>
    f.databaseConnectionShare > 0.8 &&
    `${Math.round(f.databaseConnectionShare * 100)}% of the database connections are in use`,
};

/** The API may not read the list of changes, so the clock notes for /metrics how late the search rows are. */
const noteSearchLate = (db: Db) =>
  sql`insert into system_run (name, ran_at, details)
    select 'watch', now(), jsonb_build_object('searchLate', coalesce(extract(epoch from now() - min(changed_at)), 0))
    from search_change
    on conflict (name) do update set ran_at = now(), details = excluded.details`
    .execute(db)
    .catch((error) => console.error("search lateness not noted", (error as Error).message));

/** One message an hour at most, with everything that is wrong. */
async function tell(db: Db, send: typeof sendText, contact: string): Promise<void> {
  const found = await measureSystem(db);
  const wrong = Object.values(ALARMS)
    .map((alarm) => alarm(found))
    .filter(Boolean);
  if (!wrong.length) {
    if (found.alertUnsent) await sql`update system_run set details = '{}' where name = 'alert'`.execute(db);
    return;
  }
  const { rows } = await sql`
      insert into system_run (name, ran_at, details) values ('alert', now(), ${JSON.stringify({ wrong })}::jsonb)
      on conflict (name) do update set ran_at = now(), details = excluded.details
      where system_run.ran_at < now() - interval '1 hour' returning name`.execute(db);
  if (!rows.length) return;
  try {
    await send(contact, attentionText(wrong.join(", ")), "alert");
  } catch (error) {
    // Again in five minutes, not in an hour.
    await sql`update system_run set ran_at = now() - interval '55 minutes', details = details || '{"unsent": true}'
      where name = 'alert'`.execute(db);
    throw error;
  }
}

/**
 * Asks the address of a watcher outside our servers. When the asking stops, the watcher calls us by
 * its own way. So it also stops while our own message cannot be sent.
 */
async function signOfLife(db: Db, address: string): Promise<void> {
  const { rows } = await sql`select 1 from system_run where name = 'alert' and details ? 'unsent'`.execute(db);
  if (rows.length) return;
  try {
    const answer = await fetch(address, { signal: AbortSignal.timeout(5000) });
    await answer.body?.cancel();
    if (!answer.ok) console.error("sign of life refused", answer.status);
  } catch (error) {
    // The address holds a key, so it is never written.
    console.error("sign of life not sent", scrub((error as Error).name));
  }
}

export async function warnOnCall(
  db: Db,
  send = sendText,
  contact = env.ALERT_CONTACT,
  watcher = env.WATCHER_URL,
): Promise<void> {
  await noteSearchLate(db);
  if (contact) await tell(db, send, contact);
  if (watcher) await signOfLife(db, watcher);
}
