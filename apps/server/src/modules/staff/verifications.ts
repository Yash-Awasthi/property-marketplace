import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { notify } from "../../notify.ts";
import { evaluateSeller } from "../../publishing.ts";
import { settings } from "../../settings.ts";
import { sameFile } from "./papers.ts";
import { keepUntil, reason, refuseOwnCase, verdict } from "./shared.ts";

const MONTHS: Partial<Record<string, number>> = {
  identity: settings.checkMonths.identity,
  business: settings.checkMonths.business,
};

export const wrongEnd = (code: string, message: string, values?: Record<string, string>) =>
  new AppError("BAD_REQUEST", {
    fields: { expiresOn: message },
    problems: { expiresOn: { code, ...(values && { values }) } },
  });

const dayInIndia = (time: Date) => time.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** The end of a day in India that a reviewer typed. */
export function endOfDay(asked: string | undefined): Date | null {
  const end = asked ? new Date(`${asked}T23:59:59+05:30`) : null;
  if (end && end <= new Date()) throw wrongEnd("time_past", "Choose a day that has not passed");
  return end;
}

/** A pass always ends. A registration ends when it says; the others last a set time or less. */
async function endOf(trx: Trx, kind: string, asked: string | undefined): Promise<Date> {
  const end = endOfDay(asked);
  const months = MONTHS[kind];
  if (!months) {
    if (!end) throw wrongEnd("needed", "Enter the day the registration ends");
    return end;
  }
  const { rows } = await sql<{ most: Date }>`select now() + make_interval(months => ${months}::int) as most`.execute(
    trx,
  );
  const most = rows[0]!.most;
  if (!end) return most;
  if (asked! > dayInIndia(most)) {
    throw wrongEnd("too_large", "The check cannot hold that long", { most: dayInIndia(most) });
  }
  return new Date(Math.min(end.getTime(), most.getTime()));
}

/** A passed check is withdrawn, and the offers of the seller are looked at again. */
async function revoke(trx: Trx, staffId: string, id: string, why: string) {
  const row = await trx.selectFrom("verification").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
  if (!row) throw new AppError("NOT_FOUND");
  if (row.result !== "passed" || row.revokedAt) throw new AppError("WRONG_STEP");
  // Failed as well as revoked: pages that only ask for a passed check must stop showing it.
  await trx
    .updateTable("verification")
    .set({ result: "failed", note: why, revokedAt: now, revokedBy: staffId, revokeReason: why })
    // Every pass of this check goes, or an earlier one would keep it valid. Each registration number is its own.
    .where("accountId", "=", row.accountId)
    .where("kind", "=", row.kind)
    // A check of an office and one of the person stand apart.
    .where("organisationId", row.organisationId ? "=" : "is", row.organisationId)
    .where("result", "=", "passed")
    .where("revokedAt", "is", null)
    .$if(row.kind.startsWith("rera_"), (query) => query.where("reference", "=", row.reference))
    .execute();
  await audit(trx, staffId, "verification.revoke", { type: "account", id: row.accountId }, why, { kind: row.kind });
  await notify(trx, row.accountId, "offers", "check_revoked", `revoked:${id}`, { kind: row.kind, reason: why });
  await evaluateSeller(trx, row.accountId);
}

export function verifications(app: FastifyInstance) {
  app.post("/staff/verifications/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict
      .extend({ documentId: z.uuid().optional(), expiresOn: z.iso.date().optional() })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx.selectFrom("verification").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.accountId);
      // Another paper from the person closes this case and opens a new one.
      if (row.result === "expired" && row.note === "replaced") throw new AppError("PAPER_CHANGED");
      if (row.result !== "pending") throw new AppError("WRONG_STEP");
      // What the supplier was not sure of is decided on the card, which the person still has to send.
      if (row.supplierReference && !row.documentId) throw new AppError("WRONG_STEP");
      sameFile(row.documentId, body.documentId);
      const passing = body.result === "passed";
      const expiresAt = passing ? await endOf(trx, row.kind, body.expiresOn) : null;
      const twice = row.level === "risky";
      // A risky case passes only when two people say so. One refusal is enough.
      if (twice && passing && !row.checkedBy) {
        await trx
          .updateTable("verification")
          .set({ checkedBy: person.id, checkedAt: now })
          .where("id", "=", id)
          .execute();
        await trx.deleteFrom("queueClaim").where("queue", "=", "verifications").where("caseId", "=", id).execute();
        await audit(trx, person.id, "verification.first_look", { type: "account", id: row.accountId }, body.reason, {
          kind: row.kind,
        });
        return { result: "pending" as const, expiresAt: null, needsSecond: true };
      }
      if (twice && passing && row.checkedBy === person.id) throw new AppError("SECOND_PERSON");
      const second = twice && !!row.checkedBy && row.checkedBy !== person.id;
      await trx
        .updateTable("verification")
        .set({
          result: body.result,
          note: body.reason,
          ...(second ? { secondBy: person.id } : { checkedBy: person.id }),
          checkedAt: now,
          expiresAt,
          reviewedDocumentId: row.documentId,
        })
        .where("id", "=", id)
        .execute();
      if (row.documentId) await keepUntil(trx, row.documentId);
      await audit(trx, person.id, `verification.${body.result}`, { type: "account", id: row.accountId }, body.reason, {
        kind: row.kind,
      });
      await notify(trx, row.accountId, "offers", `verification_${body.result}`, `verification:${id}`, {
        kind: row.kind,
        reason: body.reason,
      });
      await evaluateSeller(trx, row.accountId);
      return { result: body.result, expiresAt };
    });
  });

  app.post("/staff/verifications/:id/revoke", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx.selectFrom("verification").where("id", "=", id).select("accountId").executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.accountId);
      await revoke(trx, person.id, id, body.reason);
      return { result: "revoked" };
    });
  });

  /** The register of the state was looked at again. "failed" says that the registration no longer holds. */
  app.post("/staff/registrations/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx.selectFrom("verification").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.accountId);
      if (!row.kind.startsWith("rera_") || row.result !== "passed" || row.revokedAt) throw new AppError("WRONG_STEP");
      if (body.result === "failed") {
        await revoke(trx, person.id, id, body.reason);
        return { result: "revoked" };
      }
      await trx.updateTable("verification").set({ lookedAgainAt: now }).where("id", "=", id).execute();
      await audit(trx, person.id, "verification.look_again", { type: "account", id: row.accountId }, body.reason, {
        kind: row.kind,
      });
      return { result: "passed" };
    });
  });

  /** The look afterwards at a pass that no person saw. "failed" says it was wrong. */
  app.post("/staff/identity-samples/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx.selectFrom("verification").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.accountId);
      if (!row.sampled || row.checkedBy || row.result !== "passed" || row.revokedAt) throw new AppError("WRONG_STEP");
      await trx.updateTable("verification").set({ checkedBy: person.id }).where("id", "=", id).execute();
      if (body.result === "failed") await revoke(trx, person.id, id, body.reason);
      else {
        await audit(trx, person.id, "verification.sample", { type: "account", id: row.accountId }, body.reason);
      }
      return { result: body.result === "failed" ? "revoked" : "passed" };
    });
  });
}
