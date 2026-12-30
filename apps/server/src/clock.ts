import { endAccounts } from "./account-end.ts";
import { sendSearchAlerts } from "./clock/alerts.ts";
import { measureApprovals } from "./clock/approval-time.ts";
import { learnAreas } from "./clock/areas.ts";
import { reviewAvailability } from "./clock/availability.ts";
import { measureBudgets } from "./clock/budgets.ts";
import { endUnansweredCalls } from "./clock/calls.ts";
import { endOldChecks } from "./clock/checks.ts";
import { raiseLateComplaints } from "./clock/complaints.ts";
import { finishContactChanges } from "./clock/contacts.ts";
import { askAboutDeals } from "./clock/deals.ts";
import { listDeletions } from "./clock/deletions.ts";
import { raiseDuties } from "./clock/duties.ts";
import { runFees } from "./clock/fees.ts";
import { checkFilesAgain, sweepFiles } from "./clock/files.ts";
import { tellIncidentPeople } from "./clock/incidents.ts";
import { checkLandAppointments } from "./clock/live-checks.ts";
import { sendNotices } from "./clock/notices.ts";
import { warnOnCall } from "./clock/on-call.ts";
import { endOwnerRequests } from "./clock/owner-requests.ts";
import { measurePrices } from "./clock/prices.ts";
import { endUnansweredReferrals } from "./clock/referrals.ts";
import { refundBrokenPromises } from "./clock/refunds.ts";
import { countOldData, deleteOldData } from "./clock/retention.ts";
import { endUnansweredSales, findFalseSales } from "./clock/sales.ts";
import { tellSavedChanges } from "./clock/saved.ts";
import { buildSearch, rebuildSearch } from "./clock/search-row.ts";
import { findLinkedAccounts, findSignals } from "./clock/signals.ts";
import { applyStateRules } from "./clock/states.ts";
import { publishTrustReport } from "./clock/trust-report.ts";
import { remindVisits } from "./clock/visits.ts";
import { makeCopies } from "./data-copy.ts";
import { sql } from "./db.ts";
import { runImports } from "./modules/bulk-import.ts";
import { askWaiting } from "./modules/identity-check.ts";
import { countAnswers, remindLeads } from "./modules/leads.ts";
import { sendPartnerEvents } from "./partner-events.ts";
import { askPayments, comparePayments, endCampaigns, sendRefunds } from "./payments.ts";
import { watchPhoneCalls } from "./phone-calls.ts";
import { takeRegisteredPrices } from "./registered-prices.ts";
import { countMonths } from "./reporting.ts";
import { lookAtRegisters } from "./rera-register.ts";
import type { Task } from "./schedule.ts";
import { switches } from "./settings.ts";
import { endHidden } from "./take-down.ts";
import { compareAddresses } from "./travel-time.ts";

export { lateSearches } from "./clock/alerts.ts";
export { overdueOffers } from "./clock/availability.ts";
export { URGENT, urgentText } from "./clock/complaints.ts";
export { attentionText } from "./clock/on-call.ts";
export { buildAllSearch } from "./clock/search-row.ts";
export {
  applyStateRules,
  askAboutDeals,
  buildSearch,
  checkFilesAgain,
  checkLandAppointments,
  countOldData,
  deleteOldData,
  endAccounts,
  endOldChecks,
  endOwnerRequests,
  endUnansweredCalls,
  endUnansweredReferrals,
  endUnansweredSales,
  findFalseSales,
  findSignals,
  finishContactChanges,
  learnAreas,
  listDeletions,
  makeCopies,
  measurePrices,
  publishTrustReport,
  raiseDuties,
  raiseLateComplaints,
  rebuildSearch,
  refundBrokenPromises,
  remindVisits,
  reviewAvailability,
  sendNotices,
  sendSearchAlerts,
  sweepFiles,
  tellIncidentPeople,
  warnOnCall,
};

const HOUR = 3600;

/** Every task that runs by the clock. The first ones get a free place first. */
export const TASKS: readonly Task[] = [
  { name: "notices", every: 5, limit: 60, run: sendNotices },
  { name: "search-rows", every: 5, limit: 60, run: (db) => buildSearch(db) },
  // Does work once a day, in parts.
  { name: "search-rebuild", every: 60, limit: 300, run: (db) => rebuildSearch(db) },
  { name: "calls", every: 15, limit: 60, run: endUnansweredCalls },
  { name: "account-ends", every: 15, limit: 600, run: endAccounts },
  { name: "data-copies", every: 15, limit: 600, run: makeCopies },
  { name: "deletions", every: 60, limit: 60, run: listDeletions },
  { name: "contacts", every: 60, limit: 60, run: finishContactChanges },
  { name: "duties", every: 60, limit: 60, run: raiseDuties },
  { name: "complaints", every: 60, limit: 60, run: raiseLateComplaints },
  { name: "incidents", every: 60, limit: 300, run: tellIncidentPeople },
  { name: "visits", every: 60, limit: 60, run: remindVisits },
  { name: "live-checks", every: 60, limit: 300, run: checkLandAppointments },
  { name: "checks", every: 60, limit: 300, run: endOldChecks },
  { name: "files", every: 60, limit: 60, run: checkFilesAgain },
  { name: "file-sweep", every: 24 * HOUR, limit: 1800, run: sweepFiles, night: true },
  { name: "states", every: 60, limit: 300, run: applyStateRules },
  { name: "deals", every: 3600, limit: 60, run: askAboutDeals },
  { name: "owner-requests", every: 300, limit: 60, run: endOwnerRequests },
  { name: "referrals", every: 300, limit: 60, run: endUnansweredReferrals },
  { name: "refunds", every: 300, limit: 60, run: refundBrokenPromises },
  { name: "refunds-sent", every: 300, limit: 900, run: sendRefunds },
  { name: "payments", every: 300, limit: 900, run: askPayments },
  { name: "payments-compared", every: 24 * HOUR, limit: 300, run: comparePayments },
  { name: "fees", every: HOUR, limit: 900, run: runFees, heavy: true },
  { name: "adverts-ended", every: 300, limit: 60, run: endCampaigns },
  { name: "sales", every: 300, limit: 300, run: endUnansweredSales },
  { name: "false-sales", every: 3600, limit: 3600, run: findFalseSales },
  { name: "areas", every: 300, limit: 600, run: learnAreas, heavy: true },
  { name: "availability", every: 300, limit: 300, run: reviewAvailability, on: () => switches.jobAvailability },
  { name: "alerts", every: 300, limit: 300, run: sendSearchAlerts, on: () => switches.jobAlerts },
  { name: "saved-changes", every: 300, limit: 300, run: tellSavedChanges, on: () => switches.jobPriceNotices },
  { name: "hidden-files", every: HOUR, limit: 300, run: endHidden },
  { name: "retention", every: HOUR, limit: 900, run: deleteOldData },
  { name: "prices", every: HOUR, limit: 300, run: measurePrices, on: () => switches.jobPrices, heavy: true },
  {
    name: "registered-prices",
    every: 24 * HOUR,
    limit: 600,
    run: takeRegisteredPrices,
    on: () => switches.registeredPrices,
  },
  // Also with the feature off, to drop what is too old.
  { name: "address-hints", every: 300, limit: 300, run: compareAddresses },
  { name: "signals", every: HOUR, limit: 300, run: findSignals, on: () => switches.jobSignals, heavy: true },
  {
    name: "linked-accounts",
    every: 24 * HOUR,
    limit: 900,
    run: findLinkedAccounts,
    heavy: true,
  },
  { name: "imports", every: 15, limit: 600, run: runImports, on: () => switches.bulkImport },
  { name: "lead-reminders", every: 60, limit: 60, run: remindLeads },
  { name: "approval-time", every: 24 * HOUR, limit: 300, run: (db) => measureApprovals(db) },
  { name: "budgets", every: 24 * HOUR, limit: 600, run: (db) => measureBudgets(db), heavy: true, night: true },
  { name: "seller-answers", every: 24 * HOUR, limit: 600, run: countAnswers, heavy: true, night: true },
  {
    name: "trust-report",
    every: HOUR,
    limit: 300,
    night: true,
    run: publishTrustReport,
    on: () => switches.jobTrustReport,
    heavy: true,
  },
  { name: "identity-answers", every: 300, limit: 600, run: askWaiting, on: () => switches.identitySupplier },
  { name: "registers", every: HOUR, limit: 900, run: lookAtRegisters, on: () => switches.registers },
  { name: "figures", every: 24 * HOUR, limit: 1800, run: countMonths, heavy: true, night: true },
  { name: "partner-events", every: 15, limit: 600, run: sendPartnerEvents, on: () => switches.partners },
  // Also with the switch off, for calls that are going on.
  { name: "phone-calls", every: 5, limit: 120, run: watchPhoneCalls },
  {
    name: "month-parts",
    every: 24 * HOUR,
    limit: 60,
    run: async (db) => void (await sql`select make_month_parts()`.execute(db)),
  },
  { name: "on-call", every: 60, limit: 60, run: (db) => warnOnCall(db) },
];
