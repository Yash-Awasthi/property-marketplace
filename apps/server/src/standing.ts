import { asSystem, bySystem } from "./acting.ts";
import { audit } from "./audit.ts";
import { asAccount, type Db, sql, type Trx } from "./db.ts";
import { notify, tellAdmins } from "./notify.ts";
import { evaluateSeller } from "./publishing.ts";
import { settings } from "./settings.ts";

/** Warnings of words.ts that are about money. */
const PAYMENT_WARNINGS = ["fee_before_visit", "qr_payment"];

interface Change {
  /** Who decided it. An appeal goes to somebody else. */
  actor: string;
  reason: string;
  details?: Record<string, unknown>;
}

/**
 * Restricts an account and pauses its live offers. With `review`, a person still has to look
 * at it, and `restricted_until` is the time by which they do. Without, it stays until lifted.
 */
export const restrict = bySystem(setRestriction);
async function setRestriction(
  trx: Trx,
  accountId: string,
  { actor, reason, details, review }: Change & { review: boolean },
): Promise<boolean> {
  const changed = await trx
    .updateTable("account")
    .set({
      status: "restricted",
      restrictedReason: reason,
      restrictedUntil: review ? sql<Date>`now() + make_interval(hours => ${settings.restriction.reviewHours})` : null,
    })
    .where("id", "=", accountId)
    .where("status", "in", ["active", "suspended"])
    .returning("id")
    .executeTakeFirst();
  if (!changed) return false;
  await audit(trx, actor, "account.restrict", { type: "account", id: accountId }, reason, {
    ...details,
    told: [accountId],
  });
  await notify(trx, accountId, "security", "account_restricted", `restricted:${accountId}:${Date.now()}`);
  await evaluateSeller(trx, accountId);
  return true;
}

/** Makes a restricted or banned account active again. Offers paused for it come back by themselves. */
export const lift = bySystem(endRestriction);
async function endRestriction(trx: Trx, accountId: string, { actor, reason, details }: Change): Promise<boolean> {
  const changed = await trx
    .updateTable("account")
    .set({ status: "active", restrictedReason: null, restrictedUntil: null })
    .where("id", "=", accountId)
    .where("status", "in", ["restricted", "suspended"])
    .returning("id")
    .executeTakeFirst();
  if (!changed) return false;
  await audit(trx, actor, "account.restore", { type: "account", id: accountId }, reason, {
    ...details,
    told: [accountId],
  });
  await notify(trx, accountId, "security", "decision_undone", `restored:${accountId}:${Date.now()}`);
  await evaluateSeller(trx, accountId);
  return true;
}

/**
 * After a report about a message is upheld: restricts its sender once enough of their warnings
 * about payments are confirmed that way. Warnings before the last lifting do not count again.
 */
export async function restrictForWarnings(db: Db, complaintNumber: number): Promise<void> {
  const report = await asSystem(() =>
    db
      .selectFrom("complaint")
      .where("number", "=", complaintNumber)
      .where("subjectType", "=", "message")
      .where("outcome", "=", "upheld")
      .select(["subjectId", "raisedBy", "decidedBy"])
      .executeTakeFirst(),
  );
  if (!report?.raisedBy || !report.decidedBy || !report.subjectId) return;
  // A message is shown only to the two in its chat, so it is read as one of them.
  const message = await asAccount(db, report.raisedBy, (trx) =>
    trx
      .selectFrom("message")
      .where("id", "=", report.subjectId!)
      .where("warning", "in", PAYMENT_WARNINGS)
      .select("senderId")
      .executeTakeFirst(),
  );
  const sender = message?.senderId;
  if (!sender) return;
  await asAccount(db, sender, async (trx) => {
    // The reports are those of others. Only their number is used.
    const { rows } = await asSystem(() =>
      sql<{ confirmed: number }>`
      select count(distinct m.id)::int as confirmed
      from complaint c join message m on m.id = c.subject_id
      where c.subject_type = 'message' and c.outcome = 'upheld' and m.sender_id = ${sender}
        and m.warning = any(${PAYMENT_WARNINGS}::text[])
        and c.resolved_at > coalesce((
          select max(recorded_at) from audit_event
          where subject_type = 'account' and subject_id = ${sender} and action = 'account.restore'
        ), '-infinity')`.execute(trx),
    );
    const confirmed = rows[0]!.confirmed;
    if (confirmed < settings.restriction.warnings) return;
    const found = await trx.selectFrom("account").where("id", "=", sender).select("status").executeTakeFirst();
    if (found?.status !== "active") return;
    // About a colleague only administrators decide.
    const staff = await trx
      .selectFrom("accountRole")
      .where("accountId", "=", sender)
      .where("role", "in", ["reviewer", "support", "admin"])
      .select("role")
      .limit(1)
      .executeTakeFirst();
    if (staff) {
      const key = `staff-warned:${sender}:${report.subjectId}`;
      return tellAdmins(trx, "staff_warned", key, { accountId: sender }, sender);
    }
    await restrict(trx, sender, {
      actor: report.decidedBy!,
      reason: "payment_requests",
      details: { automatic: true, warnings: confirmed },
      review: true,
    });
  });
}
