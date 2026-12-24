import { sendSearchAlerts } from "./clock/alerts.ts";
import { reviewAvailability } from "./clock/availability.ts";
import { endUnansweredCalls } from "./clock/calls.ts";
import { endOldChecks } from "./clock/checks.ts";
import { raiseLateComplaints } from "./clock/complaints.ts";
import { listDeletions } from "./clock/deletions.ts";
import { raiseDuties } from "./clock/duties.ts";
import { checkFilesAgain } from "./clock/files.ts";
import { tellIncidentPeople } from "./clock/incidents.ts";
import { sendNotices } from "./clock/notices.ts";
import { warnOnCall } from "./clock/on-call.ts";
import { measurePrices } from "./clock/prices.ts";
import { refundBrokenPromises } from "./clock/refunds.ts";
import { deleteOldChats, deleteOldData } from "./clock/retention.ts";
import { findSignals } from "./clock/signals.ts";
import { publishTrustReport } from "./clock/trust-report.ts";
import { remindVisits } from "./clock/visits.ts";
import type { Db } from "./db.ts";

export {
  checkFilesAgain,
  deleteOldChats,
  deleteOldData,
  endOldChecks,
  endUnansweredCalls,
  findSignals,
  listDeletions,
  measurePrices,
  publishTrustReport,
  raiseDuties,
  raiseLateComplaints,
  refundBrokenPromises,
  remindVisits,
  reviewAvailability,
  sendNotices,
  sendSearchAlerts,
  tellIncidentPeople,
  warnOnCall,
};

const EVERY_MINUTE = [
  endUnansweredCalls,
  raiseLateComplaints,
  raiseDuties,
  tellIncidentPeople,
  remindVisits,
  sendSearchAlerts,
  sendNotices,
  reviewAvailability,
  endOldChecks,
  refundBrokenPromises,
  checkFilesAgain,
  listDeletions,
  warnOnCall,
];
const EVERY_HOUR = [deleteOldChats, deleteOldData, measurePrices, findSignals, publishTrustReport];

/** One failing task does not stop the others. The next run tries it again. */
export async function tick(db: Db, hourly: boolean): Promise<void> {
  const failures: unknown[] = [];
  for (const task of hourly ? [...EVERY_MINUTE, ...EVERY_HOUR] : EVERY_MINUTE) {
    try {
      await task(db);
    } catch (error) {
      console.error(`task ${task.name} failed`, error);
      failures.push(error);
    }
  }
  if (failures.length) throw new AggregateError(failures, `${failures.length} tasks failed`);
}
