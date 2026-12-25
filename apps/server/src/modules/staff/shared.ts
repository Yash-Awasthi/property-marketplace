import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import type { Person } from "../../http.ts";
import { settings } from "../../settings.ts";

export const reason = z.string().trim().min(5).max(1000);
export const verdict = z.object({ result: z.enum(["passed", "failed"]), reason });

/** Staff may not decide about themselves or a property they sell. */
export async function refuseOwnCase(trx: Trx, person: Person, accountId: string | null, propertyId?: string) {
  if (accountId === person.id) throw new AppError("NOT_ALLOWED");
  if (!propertyId) return;
  const own = await trx
    .selectFrom("offer")
    .where("propertyId", "=", propertyId)
    .where("sellerId", "=", person.id)
    .select("id")
    .limit(1)
    .executeTakeFirst();
  if (own) throw new AppError("NOT_ALLOWED");
}

/** Nobody works for us with the role that every account has. */
export const staffRoles = async (trx: Trx, accountId: string) =>
  (
    await trx
      .selectFrom("accountRole")
      .where("accountId", "=", accountId)
      .where("role", "in", ["reviewer", "support", "admin"])
      .select("role")
      .execute()
  ).map(({ role }) => role);

/** One request waits for each action and thing. Asked again it is given back, unless its time has ended. */
export async function askSecondPerson(
  trx: Trx,
  person: { id: string },
  action: string,
  type: string,
  id: string,
  why: string,
) {
  const made = await trx
    .insertInto("staffApproval")
    .values({ action, subjectType: type, subjectId: id, requestedBy: person.id, reason: why })
    .onConflict((conflict) =>
      conflict
        .columns(["action", "subjectId"])
        .where("decision", "is", null)
        .doUpdateSet({ requestedBy: person.id, reason: why, createdAt: sql`default`, endsAt: sql`default` })
        .where("staffApproval.endsAt", "<=", now),
    )
    .returning(["id", "action", "createdAt"])
    .executeTakeFirst();
  return (
    made ??
    trx
      .selectFrom("staffApproval")
      .where("action", "=", action)
      .where("subjectId", "=", id)
      .where("decision", "is", null)
      .select(["id", "action", "createdAt"])
      .executeTakeFirstOrThrow()
  );
}

/** A claim counts only until its time ends. */
export const activeClaim = (trx: Trx, queue: string, caseId: string) =>
  trx
    .selectFrom("queueClaim")
    .innerJoin("account", "account.id", "queueClaim.staffId")
    .where("queue", "=", queue)
    .where("caseId", "=", caseId)
    .where("endsAt", ">", now)
    .select(["queueClaim.staffId", "queueClaim.endsAt", "account.displayName"])
    .executeTakeFirst();

export const claimedByOther = (claim: { displayName: string; endsAt: Date | string }) =>
  new AppError("CLAIMED", { extra: { by: claim.displayName, until: claim.endsAt } });

/** For decisions that the hook of the queues does not see. */
export async function refuseClaimed(trx: Trx, person: Person, queue: string, caseId: string) {
  const claim = await activeClaim(trx, queue, caseId);
  if (claim && claim.staffId !== person.id) throw claimedByOther(claim);
}

/** One statement decides, so of two people who claim at once only one gets the case. */
export async function claimCase(trx: Trx, person: Person, queue: string, caseId: string, takeOver: boolean) {
  const before = takeOver ? await activeClaim(trx, queue, caseId) : undefined;
  const endsAt = sql<Date>`now() + make_interval(mins => ${settings.claimMinutes})`;
  const claim = await trx
    .insertInto("queueClaim")
    .values({ queue, caseId, staffId: person.id, endsAt })
    .onConflict((conflict) =>
      conflict
        .columns(["queue", "caseId"])
        .doUpdateSet({ staffId: person.id, endsAt })
        .where(sql<boolean>`${takeOver} or queue_claim.ends_at <= now() or queue_claim.staff_id = ${person.id}::uuid`),
    )
    .returning("endsAt")
    .executeTakeFirst();
  if (!claim) throw claimedByOther((await activeClaim(trx, queue, caseId))!);
  if (before && before.staffId !== person.id) {
    await audit(trx, person.id, "claim.take_over", { type: queue, id: caseId }, null, { from: before.staffId });
  }
  return { endsAt: claim.endsAt };
}

/** The paper has done its work. It is deleted later, unless a case holds it. */
export const keepUntil = (trx: Trx, documentId: string) =>
  sql`select set_document_end(${documentId}::uuid, ${settings.documentKeepDays}::int)`.execute(trx);
