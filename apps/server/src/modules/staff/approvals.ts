import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now, type Trx } from "../../db.ts";
import type { RoleName } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { mergeProperties, undoMerge } from "../../merging.ts";
import { setStatus } from "../../publishing.ts";
import { recordSecurity } from "../../security.ts";
import { endSessions, type StaffRole, takeRole } from "./roles.ts";
import { askSecondPerson, reason, refuseOwnCase } from "./shared.ts";

/** Changes to who is staff and how they sign in. */
const ADMIN_ONLY = /^(role|passkey)\./;

const isAdmin = async (trx: Trx, accountId: string) =>
  Boolean(
    await trx
      .selectFrom("accountRole")
      .where("accountId", "=", accountId)
      .where("role", "=", "admin")
      .select("accountId")
      .executeTakeFirst(),
  );

export function approvals(app: FastifyInstance) {
  /** For a staff member who lost their passkeys and so cannot remove them. */
  app.post("/staff/passkey-resets", async (request) => {
    staff(request, "admin");
    const body = z.object({ accountId: z.uuid(), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      await refuseOwnCase(trx, person, body.accountId);
      const held = await trx
        .selectFrom("passkey")
        .innerJoin("accountRole", "accountRole.accountId", "passkey.accountId")
        .where("passkey.accountId", "=", body.accountId)
        .where("accountRole.role", "in", ["reviewer", "support", "admin"])
        .select("passkey.accountId")
        .limit(1)
        .executeTakeFirst();
      if (!held) throw new AppError("NOT_FOUND");
      return askSecondPerson(trx, person, "passkey.reset", "account", body.accountId, body.reason);
    });
  });

  app.post("/staff/approvals/:id", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ decision: z.enum(["approved", "refused"]) }).parse(request.body);
    return change(request, async (trx, person) => {
      const approval = await trx
        .selectFrom("staffApproval")
        .where("id", "=", id)
        .where("decision", "is", null)
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      if (!approval) throw new AppError("WRONG_STEP");
      if (approval.requestedBy === person.id) throw new AppError("SECOND_PERSON");
      if (ADMIN_ONLY.test(approval.action)) {
        if (!person.roles.includes("admin")) throw new AppError("NOT_ALLOWED");
        // Whoever has lost the role since asking can no longer ask.
        if (body.decision === "approved" && !(await isAdmin(trx, approval.requestedBy))) {
          throw new AppError("WRONG_STEP");
        }
      }
      await trx
        .updateTable("staffApproval")
        .set({ decision: body.decision, approvedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .execute();
      await audit(
        trx,
        person.id,
        `approval.${body.decision}`,
        { type: approval.subjectType, id: approval.subjectId },
        approval.reason,
        {
          action: approval.action,
          requestedBy: approval.requestedBy,
        },
      );
      if (body.decision === "refused") return { decision: body.decision };

      if (approval.action === "property.merge") {
        const match = await trx
          .updateTable("matchDecision")
          .set({ outcome: "same", decidedBy: approval.requestedBy, decidedAt: now, reason: approval.reason })
          .where("id", "=", approval.subjectId)
          .where("outcome", "=", "waiting")
          .returning(["propertyId", "candidateId"])
          .executeTakeFirst();
        if (!match) throw new AppError("WRONG_STEP");
        await refuseOwnCase(trx, person, null, match.propertyId);
        await refuseOwnCase(trx, person, null, match.candidateId);
        await trx
          .updateTable("matchDecision")
          .set({ outcome: "same", decidedAt: now, reason: "merged with another match" })
          .where("outcome", "=", "waiting")
          .where("propertyId", "=", match.propertyId)
          .execute();
        return { mergeId: await mergeProperties(trx, match.propertyId, match.candidateId, id, person.id) };
      }
      if (approval.action === "property.unmerge") {
        await undoMerge(trx, approval.subjectId, person.id);
      } else if (approval.action === "account.suspend") {
        await refuseOwnCase(trx, person, approval.subjectId);
        await trx.updateTable("account").set({ status: "suspended" }).where("id", "=", approval.subjectId).execute();
        await endSessions(trx, approval.subjectId);
        const open = await trx
          .selectFrom("offer")
          .where("sellerId", "=", approval.subjectId)
          .where("status", "in", ["draft", "checking", "live", "paused"])
          .select("id")
          .execute();
        for (const offer of open) await setStatus(trx, offer.id, "removed", approval.reason);
      } else if (approval.action.startsWith("role.grant.")) {
        const role = approval.action.slice("role.grant.".length) as RoleName;
        await trx
          .insertInto("accountRole")
          .values({ accountId: approval.subjectId, role, grantedBy: approval.requestedBy })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      } else if (approval.action.startsWith("role.revoke.")) {
        const role = approval.action.slice("role.revoke.".length) as StaffRole;
        await refuseOwnCase(trx, person, approval.subjectId);
        await takeRole(trx, person.id, approval.subjectId, role, approval.reason);
      } else if (approval.action === "passkey.reset") {
        await refuseOwnCase(trx, person, approval.subjectId);
        await trx.deleteFrom("passkey").where("accountId", "=", approval.subjectId).execute();
        await trx.deleteFrom("passkeyChallenge").where("accountId", "=", approval.subjectId).execute();
        await endSessions(trx, approval.subjectId);
        await recordSecurity(trx, request, "passkey_removed", approval.subjectId, { reset: id });
      }
      return { decision: body.decision };
    });
  });
}
