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

const wrongEnd = (code: string, message: string, values?: Record<string, string>) =>
  new AppError("BAD_REQUEST", {
    fields: { expiresOn: message },
    problems: { expiresOn: { code, ...(values && { values }) } },
  });

const dayInIndia = (time: Date) => time.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** A pass always ends. A registration ends when it says; the others last a set time or less. */
async function endOf(trx: Trx, kind: string, asked: string | undefined): Promise<Date> {
  const end = asked ? new Date(`${asked}T23:59:59+05:30`) : null;
  if (end && end <= new Date()) throw wrongEnd("time_past", "Choose a day that has not passed");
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
      sameFile(row.documentId, body.documentId);
      const expiresAt = body.result === "passed" ? await endOf(trx, row.kind, body.expiresOn) : null;
      await trx
        .updateTable("verification")
        .set({
          result: body.result,
          note: body.reason,
          checkedBy: person.id,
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
      const row = await trx.selectFrom("verification").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.accountId);
      if (row.result !== "passed" || row.revokedAt) throw new AppError("WRONG_STEP");
      // Failed as well as revoked: pages that only ask for a passed check must stop showing it.
      await trx
        .updateTable("verification")
        .set({ result: "failed", note: body.reason, revokedAt: now, revokedBy: person.id, revokeReason: body.reason })
        // Every pass of this check goes, or an earlier one would keep it valid. Each registration number is its own.
        .where("accountId", "=", row.accountId)
        .where("kind", "=", row.kind)
        .where("result", "=", "passed")
        .where("revokedAt", "is", null)
        .$if(row.kind.startsWith("rera_"), (query) => query.where("reference", "=", row.reference))
        .execute();
      await audit(trx, person.id, "verification.revoke", { type: "account", id: row.accountId }, body.reason, {
        kind: row.kind,
      });
      await notify(trx, row.accountId, "offers", "check_revoked", `revoked:${id}`, {
        kind: row.kind,
        reason: body.reason,
      });
      await evaluateSeller(trx, row.accountId);
      return { result: "revoked" };
    });
  });
}
