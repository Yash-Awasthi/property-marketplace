import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { now, type Trx } from "../../db.ts";
import type { RoleName } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, staff } from "../../http.ts";
import { mergeProperties, separateOffer, undoMerge } from "../../merging.ts";
import { notify } from "../../notify.ts";
import { worksInOffice } from "../../office.ts";
import { setStatus } from "../../publishing.ts";
import { recordSecurity } from "../../security.ts";
import { lift, restrict } from "../../standing.ts";
import { isAbout } from "../duties.ts";
import { endSessions, keepEnoughAdmins, type StaffRole, takeRole } from "./roles.ts";
import { askSecondPerson, reason, refuseOwnCase, staffRoles } from "./shared.ts";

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

/** Each removed offer gets its own record, so that each can be appealed. */
async function ban(trx: Trx, approval: { subjectId: string; requestedBy: string; reason: string }, approvedBy: string) {
  const { subjectId: id, requestedBy, reason: why } = approval;
  await keepEnoughAdmins(trx, id);
  const banned = await trx
    .updateTable("account")
    .set({ status: "suspended", restrictedReason: why, restrictedUntil: null })
    .where("id", "=", id)
    .where("status", "in", ["active", "restricted"])
    .returning("id")
    .executeTakeFirst();
  if (!banned) throw new AppError("WRONG_STEP");
  await endSessions(trx, id);
  const details = { approvedBy, told: [id] };
  await audit(trx, requestedBy, "account.suspend", { type: "account", id }, why, details);
  await notify(trx, id, "security", "appeal_open", `banned:${id}:${Date.now()}`);
  const open = await trx
    .selectFrom("offer")
    .where("sellerId", "=", id)
    .where("status", "in", ["draft", "checking", "live", "paused"])
    .select("id")
    .orderBy("id")
    .execute();
  for (const offer of open) {
    await setStatus(trx, offer.id, "removed", why);
    await audit(trx, requestedBy, "offer.remove", { type: "offer", id: offer.id }, why, details);
    await notify(trx, id, "offers", "offer_removed", `removed:${offer.id}:${Date.now()}`, {
      offerId: offer.id,
      reason: why,
    });
  }
}

/** Only the account of a colleague waits for this step. Both people are administrators. */
async function restrictStaff(
  trx: Trx,
  approval: { subjectId: string; requestedBy: string; reason: string },
  approvedBy: string,
) {
  const { subjectId: id, requestedBy, reason: why } = approval;
  const roles = await staffRoles(trx, id);
  if (!roles.length || !(await isAdmin(trx, requestedBy))) throw new AppError("WRONG_STEP");
  if (roles.includes("admin")) await keepEnoughAdmins(trx, id);
  await restrict(trx, id, { actor: requestedBy, reason: why, details: { approvedBy }, review: false });
}

/** The properties that a merge or a separation is about. */
async function propertiesOf(trx: Trx, { action, subjectId }: { action: string; subjectId: string }) {
  if (action === "property.merge") {
    const row = await trx
      .selectFrom("matchDecision")
      .where("id", "=", subjectId)
      .select(["propertyId", "candidateId"])
      .executeTakeFirst();
    return row ? [row.propertyId, row.candidateId] : [];
  }
  if (action === "property.unmerge") {
    const row = await trx
      .selectFrom("propertyMerge")
      .where("id", "=", subjectId)
      .select(["fromProperty", "intoProperty"])
      .executeTakeFirst();
    return row ? [row.fromProperty, row.intoProperty] : [];
  }
  if (action !== "offer.separate") return [];
  const row = await trx.selectFrom("offer").where("id", "=", subjectId).select("propertyId").executeTakeFirst();
  return row ? [row.propertyId] : [];
}

export function approvals(app: FastifyInstance) {
  /** For a staff member who lost their passkeys and so cannot remove them. */
  app.post("/staff/passkey-resets", async (request) => {
    staff(request, "admin");
    const body = z.object({ accountId: z.uuid(), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      await refuseOwnCase(trx, person, body.accountId);
      const held = await asSystem(() =>
        trx
          .selectFrom("passkey")
          .innerJoin("accountRole", "accountRole.accountId", "passkey.accountId")
          .where("passkey.accountId", "=", body.accountId)
          .where("accountRole.role", "in", ["reviewer", "support", "admin"])
          .select("passkey.accountId")
          .limit(1)
          .executeTakeFirst(),
      );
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
      if (body.decision === "approved" && new Date(approval.endsAt) <= new Date()) throw new AppError("WRONG_STEP");
      if (approval.requestedBy === person.id) throw new AppError("SECOND_PERSON");
      // A reviewer proposes a ban or its end, and an administrator decides.
      if (approval.action.startsWith("account.") && !person.roles.includes("admin")) throw new AppError("NOT_ALLOWED");
      if (approval.action === "order.lift") {
        if (!person.roles.includes("admin")) throw new AppError("NOT_ALLOWED");
        const order = await trx
          .selectFrom("legalOrder")
          .where("id", "=", approval.subjectId)
          .select(["subjectType", "subjectId"])
          .executeTakeFirstOrThrow();
        if (await isAbout(trx, person, order)) throw new AppError("NOT_ALLOWED");
      }
      if (ADMIN_ONLY.test(approval.action)) {
        if (!person.roles.includes("admin")) throw new AppError("NOT_ALLOWED");
        // Whoever has lost the role since asking can no longer ask.
        if (body.decision === "approved" && !(await isAdmin(trx, approval.requestedBy))) {
          throw new AppError("WRONG_STEP");
        }
      }
      // Nobody approves or refuses what is about themselves or a property they sell.
      if (approval.subjectType === "account") await refuseOwnCase(trx, person, approval.subjectId);
      for (const propertyId of await propertiesOf(trx, approval)) await refuseOwnCase(trx, person, null, propertyId);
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
        return { mergeId: await mergeProperties(trx, match.propertyId, match.candidateId, id, person.id) };
      }
      if (approval.action === "property.unmerge") {
        await undoMerge(trx, approval.subjectId, person.id);
      } else if (approval.action === "offer.separate") {
        return { propertyId: await separateOffer(trx, approval.subjectId, approval, person.id) };
      } else if (approval.action === "order.lift") {
        const lifted = await trx
          .updateTable("legalOrder")
          .set({ liftedAt: now, liftedBy: person.id })
          .where("id", "=", approval.subjectId)
          .where("action", "=", "removed")
          .where("liftedAt", "is", null)
          .returning("liftReference")
          .executeTakeFirst();
        if (!lifted) throw new AppError("WRONG_STEP");
        const subject = { type: "order", id: approval.subjectId };
        await audit(trx, approval.requestedBy, "order.lift", subject, approval.reason, {
          approvedBy: person.id,
          reference: lifted.liftReference,
        });
      } else if (approval.action === "account.suspend") {
        await ban(trx, approval, person.id);
      } else if (approval.action === "account.restore" || approval.action === "account.restrict") {
        const account = await trx
          .selectFrom("account")
          .where("id", "=", approval.subjectId)
          .select("status")
          .forUpdate()
          .executeTakeFirst();
        if (account?.status === "active" && approval.action === "account.restrict") {
          await restrictStaff(trx, approval, person.id);
          return { decision: body.decision };
        }
        const change = { actor: approval.requestedBy, reason: approval.reason, details: { approvedBy: person.id } };
        if (account?.status === "restricted" && approval.action === "account.restore") {
          // Only a restriction of a colleague waits for this step, and both people are administrators.
          const colleague = (await staffRoles(trx, approval.subjectId)).length > 0;
          if (!colleague || !(await isAdmin(trx, approval.requestedBy))) throw new AppError("WRONG_STEP");
          await lift(trx, approval.subjectId, change);
          return { decision: body.decision };
        }
        if (account?.status !== "suspended") throw new AppError("WRONG_STEP");
        // The sessions for the appeal end here. The person signs in as before.
        await endSessions(trx, approval.subjectId);
        if (approval.action === "account.restore") await lift(trx, approval.subjectId, change);
        else await restrict(trx, approval.subjectId, { ...change, review: false });
      } else if (approval.action.startsWith("role.grant.")) {
        const role = approval.action.slice("role.grant.".length) as RoleName;
        const active = await trx
          .selectFrom("account")
          .where("id", "=", approval.subjectId)
          .where("status", "=", "active")
          .where("deleteAfter", "is", null)
          .select("id")
          .forUpdate()
          .executeTakeFirst();
        if (!active) throw new AppError("WRONG_STEP");
        // Staff decide about offices, so nobody is both.
        if (await worksInOffice(trx, approval.subjectId)) throw new AppError("IN_OFFICE");
        await trx
          .insertInto("accountRole")
          .values({ accountId: approval.subjectId, role, grantedBy: approval.requestedBy })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      } else if (approval.action.startsWith("role.revoke.")) {
        const role = approval.action.slice("role.revoke.".length) as StaffRole;
        await takeRole(trx, person.id, approval.subjectId, role, approval.reason);
      } else if (approval.action === "passkey.reset") {
        await asSystem(async () => {
          await trx.deleteFrom("passkey").where("accountId", "=", approval.subjectId).execute();
          await trx.deleteFrom("passkeyChallenge").where("accountId", "=", approval.subjectId).execute();
        });
        await endSessions(trx, approval.subjectId);
        await recordSecurity(trx, request, "passkey_removed", approval.subjectId, { reset: id });
      }
      return { decision: body.decision };
    });
  });
}
