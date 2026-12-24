import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import type { RoleName } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { mergeProperties, undoMerge } from "../../merging.ts";
import { setStatus } from "../../publishing.ts";
import { refuseOwnCase } from "./shared.ts";

export function approvals(app: FastifyInstance) {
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
      if (approval.action.startsWith("role.") && !person.roles.includes("admin")) throw new AppError("NOT_ALLOWED");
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
        await trx
          .updateTable("session")
          .set({ revokedAt: now })
          .where("accountId", "=", approval.subjectId)
          .where("revokedAt", "is", null)
          .execute();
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
      }
      return { decision: body.decision };
    });
  });
}
