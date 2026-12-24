import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../audit.ts";
import { keyedHash } from "../crypto.ts";
import { asAccount, now, sql, type Trx } from "../db.ts";
import type { RoleName } from "../db-types.ts";
import { AppError } from "../errors.ts";
import { metresBetween, type Point, polygonText } from "../geo.ts";
import { change, idParam, type Person, staff } from "../http.ts";
import { mergeProperties, undoMerge } from "../merging.ts";
import { notify } from "../notify.ts";
import { evaluateOffer, evaluateSeller, setStatus } from "../publishing.ts";
import { settings } from "../settings.ts";
import { stateRules } from "../state-rules.ts";
import { contact } from "./identity.ts";

const reason = z.string().trim().min(5).max(1000);
const verdict = z.object({ result: z.enum(["passed", "failed"]), reason });

/** Staff may not decide about themselves or a property they sell. */
async function refuseOwnCase(trx: Trx, person: Person, accountId: string | null, propertyId?: string) {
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

const askSecondPerson = (trx: Trx, person: Person, action: string, type: string, id: string, why: string) =>
  trx
    .insertInto("staffApproval")
    .values({ action, subjectType: type, subjectId: id, requestedBy: person.id, reason: why })
    .returning(["id", "action", "createdAt"])
    .executeTakeFirstOrThrow();

type Queue = { roles: RoleName[]; load: (trx: Trx) => Promise<unknown[]> };

const QUEUES: Record<string, Queue> = {
  offers: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("offerCheck")
        .innerJoin("offer", "offer.id", "offerCheck.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("offer.status", "in", ["checking", "live"])
        .where("offerCheck.result", "=", "pending")
        .where((eb) =>
          eb.or([
            eb("offerCheck.kind", "in", ["location", "words", "tribal_land", "rera", "dispute"]),
            eb.and([eb("offerCheck.kind", "=", "media"), eb("offerCheck.reason", "=", "copied_photo")]),
          ]),
        )
        .select([
          "offerCheck.offerId",
          "offerCheck.kind",
          "offerCheck.reason",
          "offerCheck.updatedAt as since",
          "offer.intent",
          "offer.description",
          "offer.tribalLand",
          "offer.propertyId",
          "property.type",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
          "property.areaSqft",
          "property.details",
          "account.displayName as seller",
        ])
        .orderBy("offerCheck.updatedAt")
        .limit(50)
        .execute(),
  },
  matches: {
    roles: ["reviewer"],
    load: async (trx) => {
      const rows = await trx
        .selectFrom("matchDecision")
        .where("outcome", "=", "waiting")
        .select(["id", "propertyId", "candidateId", "score", "signals", "createdAt as since"])
        .orderBy("createdAt")
        .limit(50)
        .execute();
      if (!rows.length) return [];
      const facts = await trx
        .selectFrom("property")
        .where("id", "in", [...new Set(rows.flatMap((row) => [row.propertyId, row.candidateId]))])
        .select((eb) => [
          "id",
          "type",
          "typedAddress",
          "areaSqft",
          "latitude",
          "longitude",
          "boundaryGeojson",
          "details",
          sql<string[]>`array(select key from property_identity where property_id = ${eb.ref("property.id")})`.as(
            "keys",
          ),
          sql<unknown[]>`array(
            select m.variants -> 0 from media m join offer o on o.id = m.offer_id
            where o.property_id = ${eb.ref("property.id")} and m.state = 'ready' and m.kind = 'photo' order by m.position limit 6
          )`.as("photos"),
        ])
        .execute();
      const by = new Map(facts.map((fact) => [fact.id, fact]));
      return rows.map((row) => ({ ...row, property: by.get(row.propertyId), candidate: by.get(row.candidateId) }));
    },
  },
  verifications: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("verification")
        .innerJoin("account", "account.id", "verification.accountId")
        .where("verification.result", "=", "pending")
        .select([
          "verification.id",
          "verification.kind",
          "verification.reference",
          "verification.documentId",
          "verification.createdAt as since",
          "account.id as accountId",
          "account.displayName as name",
        ])
        .orderBy("verification.createdAt")
        .limit(50)
        .execute(),
  },
  authority: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("authority")
        .innerJoin("offer", "offer.id", "authority.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("authority.result", "=", "pending")
        .where("authority.revokedAt", "is", null)
        .where("offer.status", "in", ["checking", "live"])
        // Consent waits for the owner first. A reviewer is needed only when the owner is not a checked one.
        .where((eb) => eb.or([eb("authority.kind", "!=", "owner_consent"), eb("authority.grantedBy", "is not", null)]))
        .select([
          "authority.id",
          "authority.kind",
          "authority.note",
          "authority.documentId",
          "authority.createdAt as since",
          "offer.id as offerId",
          "offer.sellerRole",
          "property.id as propertyId",
          "property.typedAddress",
          "property.details",
          "account.displayName as seller",
        ])
        .orderBy("authority.createdAt")
        .limit(50)
        .execute(),
  },
  corrections: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("propertyCorrection")
        .innerJoin("property", "property.id", "propertyCorrection.propertyId")
        .where("propertyCorrection.result", "=", "pending")
        .select([
          "propertyCorrection.id",
          "propertyCorrection.proposed",
          "propertyCorrection.reason",
          "propertyCorrection.createdAt as since",
          "property.id as propertyId",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
          "property.areaSqft",
          "property.pinCode",
        ])
        .orderBy("propertyCorrection.createdAt")
        .limit(50)
        .execute(),
  },
  "live-video": {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("liveVideoCheck")
        .innerJoin("offer", "offer.id", "liveVideoCheck.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("liveVideoCheck.result", "=", "pending")
        .select([
          "liveVideoCheck.id",
          "liveVideoCheck.scheduledAt",
          "liveVideoCheck.createdAt as since",
          "offer.id as offerId",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
          "account.displayName as seller",
        ])
        .orderBy("liveVideoCheck.scheduledAt")
        .limit(50)
        .execute(),
  },
  "site-visits": {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("siteVisit")
        .innerJoin("offer", "offer.id", "siteVisit.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("siteVisit.visitedAt", "is", null)
        .select([
          "siteVisit.id",
          "siteVisit.scheduledAt",
          "siteVisit.createdAt as since",
          "offer.id as offerId",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
        ])
        .orderBy("siteVisit.scheduledAt")
        .limit(50)
        .execute(),
  },
  complaints: {
    roles: ["reviewer", "support"],
    load: (trx) =>
      trx
        .selectFrom("complaint")
        .where("resolvedAt", "is", null)
        .select([
          "number",
          "category",
          "subjectType",
          "subjectId",
          "description",
          "createdAt as since",
          "acknowledgeBy",
          "acknowledgedAt",
          "resolveBy",
          "escalatedAt",
          "assignedTo",
        ])
        .orderBy(sql`least(resolve_by, case when acknowledged_at is null then acknowledge_by end)`)
        .limit(50)
        .execute(),
  },
  appeals: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("complaintAppeal")
        .innerJoin("complaint", "complaint.id", "complaintAppeal.complaintId")
        .where("complaintAppeal.decidedAt", "is", null)
        .select([
          "complaint.number",
          "complaint.category",
          "complaint.subjectType",
          "complaint.subjectId",
          "complaint.outcome",
          "complaintAppeal.reason",
          "complaintAppeal.firstReviewer",
          "complaintAppeal.createdAt as since",
        ])
        .orderBy("complaintAppeal.createdAt")
        .limit(50)
        .execute(),
  },
  "data-requests": {
    roles: ["support"],
    load: (trx) =>
      trx
        .selectFrom("dataRequest")
        .where("completedAt", "is", null)
        .select(["id", "accountId", "kind", "details", "createdAt as since", "dueAt"])
        .orderBy("dueAt")
        .limit(50)
        .execute(),
  },
  papers: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("offerPaper")
        .innerJoin("offer", "offer.id", "offerPaper.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("offerPaper.result", "=", "pending")
        .where("offer.status", "in", ["checking", "live", "paused"])
        .select([
          "offerPaper.id",
          "offerPaper.kind",
          "offerPaper.documentId",
          "offerPaper.createdAt as since",
          "property.typedAddress",
          "property.details",
          "account.displayName as seller",
        ])
        .orderBy("offerPaper.createdAt")
        .limit(50)
        .execute(),
  },
  signals: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("fraudSignal")
        .innerJoin("account", "account.id", "fraudSignal.accountId")
        .where("fraudSignal.decidedAt", "is", null)
        .select([
          "fraudSignal.id",
          "fraudSignal.kind",
          "fraudSignal.accountId",
          "fraudSignal.offerId",
          "fraudSignal.details",
          "fraudSignal.createdAt as since",
          "account.displayName as name",
        ])
        .orderBy("fraudSignal.createdAt")
        .limit(50)
        .execute(),
  },
  campaigns: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("campaign")
        .innerJoin("account", "account.id", "campaign.accountId")
        .innerJoin("offer", "offer.id", "campaign.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("campaign.status", "=", "checking")
        .select([
          "campaign.id",
          "campaign.budgetPaise",
          "campaign.isProject",
          "campaign.startsAt as since",
          "campaign.endsAt",
          "property.id as propertyId",
          "property.typedAddress",
          "offer.description",
          "account.displayName as seller",
        ])
        .orderBy("campaign.id")
        .limit(50)
        .execute(),
  },
  approvals: {
    roles: ["reviewer"],
    load: (trx) =>
      trx
        .selectFrom("staffApproval")
        .innerJoin("account", "account.id", "staffApproval.requestedBy")
        .where("staffApproval.decision", "is", null)
        .select([
          "staffApproval.id",
          "staffApproval.action",
          "staffApproval.subjectType",
          "staffApproval.subjectId",
          "staffApproval.reason",
          "staffApproval.requestedBy",
          "staffApproval.createdAt as since",
          "account.displayName as requester",
        ])
        .orderBy("staffApproval.createdAt")
        .limit(50)
        .execute(),
  },
};

const DECIDABLE = ["location", "media", "words", "tribal_land", "rera", "dispute"] as const;

export async function staffModule(app: FastifyInstance) {
  const { db } = app;

  app.get("/staff/queues", async (request) => {
    const person = staff(request, "reviewer", "support");
    const allowed = Object.entries(QUEUES).filter(
      ([, queue]) => person.roles.includes("admin") || queue.roles.some((role) => person.roles.includes(role)),
    );
    const items = await db.transaction().execute(async (trx) => {
      const counts: { name: string; waiting: number }[] = [];
      for (const [name, queue] of allowed) counts.push({ name, waiting: (await queue.load(trx)).length });
      return counts;
    });
    return { items };
  });

  app.get("/staff/queues/:name", async (request) => {
    const { name } = z.object({ name: z.string() }).parse(request.params);
    const queue = Object.hasOwn(QUEUES, name) ? QUEUES[name]! : undefined;
    if (!queue) throw new AppError("NOT_FOUND");
    staff(request, ...queue.roles);
    return { items: await db.transaction().execute((trx) => queue.load(trx)) };
  });

  app.post("/staff/offers/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .union([verdict.extend({ check: z.enum(DECIDABLE) }), z.object({ action: z.literal("remove"), reason })])
      .parse(request.body);
    return change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .where("id", "=", id)
        .select(["id", "sellerId", "propertyId", "status"])
        .forUpdate()
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, offer.sellerId, offer.propertyId);
      const subject = { type: "offer", id };

      if ("action" in body) {
        if (!["checking", "live", "paused"].includes(offer.status)) throw new AppError("WRONG_STEP");
        await setStatus(trx, id, "removed", body.reason);
        await audit(trx, person.id, "offer.remove", subject, body.reason);
        await notify(trx, offer.sellerId, "offers", "offer_removed", `removed:${id}`, {
          offerId: id,
          reason: body.reason,
        });
        return { status: "removed" };
      }

      let targets = [id];
      if (body.check === "dispute") {
        const all = await trx
          .selectFrom("offer")
          .where("propertyId", "=", offer.propertyId)
          .where("status", "in", ["checking", "live", "paused"])
          .select("id")
          .orderBy("id")
          .execute();
        targets = body.result === "passed" ? all.map((row) => row.id) : [id];
        if (body.result === "passed") {
          await trx
            .updateTable("property")
            .set({ status: "open", updatedAt: now })
            .where("id", "=", offer.propertyId)
            .execute();
        }
      }
      await trx
        .insertInto("offerCheck")
        .values(
          targets.map((offerId) => ({
            offerId,
            kind: body.check,
            result: body.result,
            reason: body.reason,
            decidedBy: person.id,
          })),
        )
        .onConflict((conflict) =>
          conflict.columns(["offerId", "kind"]).doUpdateSet((eb) => ({
            result: eb.ref("excluded.result"),
            reason: eb.ref("excluded.reason"),
            decidedBy: eb.ref("excluded.decidedBy"),
            updatedAt: now,
          })),
        )
        .execute();
      await audit(trx, person.id, `offer.check.${body.check}`, subject, body.reason, { result: body.result });
      if (body.result === "failed") {
        await notify(trx, offer.sellerId, "offers", "check_failed", `check:${id}:${body.check}:${Date.now()}`, {
          offerId: id,
          check: body.check,
          reason: body.reason,
        });
      }
      let status: string | null = offer.status;
      for (const target of targets) {
        const result = await evaluateOffer(trx, target);
        if (target === id) status = result;
      }
      return { status };
    });
  });

  app.post("/staff/matches/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ same: z.boolean(), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const match = await trx
        .selectFrom("matchDecision")
        .where("id", "=", id)
        .where("outcome", "=", "waiting")
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      if (!match) throw new AppError("WRONG_STEP");
      for (const propertyId of [match.propertyId, match.candidateId])
        await refuseOwnCase(trx, person, null, propertyId);
      if (body.same) return askSecondPerson(trx, person, "property.merge", "match", id, body.reason);

      await trx
        .updateTable("matchDecision")
        .set({ outcome: "different", decidedBy: person.id, decidedAt: now, reason: body.reason })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "match.different", { type: "property", id: match.propertyId }, body.reason, {
        candidate: match.candidateId,
      });
      const offers = await trx
        .selectFrom("offer")
        .where("propertyId", "=", match.propertyId)
        .select("id")
        .orderBy("id")
        .execute();
      for (const offer of offers) await evaluateOffer(trx, offer.id);
      return { outcome: "different" };
    });
  });

  app.get("/staff/merges", async (request) => {
    staff(request, "reviewer");
    const items = await db
      .selectFrom("propertyMerge")
      .innerJoin("property as old", "old.id", "propertyMerge.fromProperty")
      .innerJoin("property as kept", "kept.id", "propertyMerge.intoProperty")
      .select([
        "propertyMerge.id",
        "propertyMerge.createdAt",
        "propertyMerge.undoneAt",
        "old.typedAddress as oldAddress",
        "kept.id as keptId",
        "kept.typedAddress as keptAddress",
      ])
      .orderBy("propertyMerge.createdAt", "desc")
      .limit(50)
      .execute();
    return { items };
  });

  app.post("/staff/merges/:id/undo", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, (trx, person) => askSecondPerson(trx, person, "property.unmerge", "merge", id, body.reason));
  });

  /** Finds one person by their exact number, email or id. Every look is recorded. */
  app.post("/staff/accounts/find", async (request) => {
    staff(request, "reviewer", "support");
    const body = z.object({ who: z.union([z.uuid(), contact]), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("account")
        .where((eb) =>
          typeof body.who === "string"
            ? eb("id", "=", body.who)
            : eb(body.who.kind === "email" ? "emailHash" : "phoneHash", "=", keyedHash(body.who.value)),
        )
        .select((eb) => [
          "id",
          "displayName",
          "status",
          "createdAt",
          sql<
            RoleName[]
          >`array(select role from account_role where account_id = ${eb.ref("account.id")} order by role)`.as("roles"),
          sql<string[]>`array(
            select distinct kind from verification where account_id = ${eb.ref("account.id")} and result = 'passed'
              and (expires_at is null or expires_at > now())
          )`.as("checks"),
          sql<number>`(select count(*) from offer where seller_id = ${eb.ref("account.id")} and status = 'live')`.as(
            "liveOffers",
          ),
          sql<number>`(
            select count(*) from complaint where outcome = 'upheld' and (subject_id = ${eb.ref("account.id")}
              or subject_id in (select id from offer where seller_id = ${eb.ref("account.id")}))
          )`.as("upheldReports"),
        ])
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, "account.find", { type: "account", id: row.id }, body.reason);
      return row;
    });
  });

  app.post("/staff/accounts/:id/action", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ action: z.enum(["restrict", "suspend", "restore"]), reason }).parse(request.body);
    return change(request, async (trx, person) => {
      await refuseOwnCase(trx, person, id);
      // A ban takes away a person's livelihood here, so one reviewer is not enough.
      if (body.action === "suspend") return askSecondPerson(trx, person, "account.suspend", "account", id, body.reason);
      const changed = await trx
        .updateTable("account")
        .set({ status: body.action === "restrict" ? "restricted" : "active" })
        .where("id", "=", id)
        .where("status", "in", ["active", "restricted", "suspended"])
        .returning("status")
        .executeTakeFirst();
      if (!changed) throw new AppError("NOT_FOUND");
      await audit(trx, person.id, `account.${body.action}`, { type: "account", id }, body.reason);
      return changed;
    });
  });

  app.post("/staff/roles", async (request) => {
    staff(request, "admin");
    const body = z
      .object({ accountId: z.uuid(), role: z.enum(["reviewer", "support", "admin"]), reason })
      .parse(request.body);
    return change(request, (trx, person) =>
      askSecondPerson(trx, person, `role.grant.${body.role}`, "account", body.accountId, body.reason),
    );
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

  app.post("/staff/verifications/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.extend({ expiresOn: z.iso.date().optional() }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx.selectFrom("verification").where("id", "=", id).selectAll().forUpdate().executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.accountId);
      if (row.result !== "pending") throw new AppError("WRONG_STEP");
      await trx
        .updateTable("verification")
        .set({
          result: body.result,
          note: body.reason,
          checkedBy: person.id,
          checkedAt: now,
          expiresAt: body.expiresOn ? new Date(`${body.expiresOn}T23:59:59+05:30`) : null,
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
      return { result: body.result };
    });
  });

  app.post("/staff/authority/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("authority")
        .innerJoin("offer", "offer.id", "authority.offerId")
        .where("authority.id", "=", id)
        .select([
          "authority.result",
          "authority.documentId",
          "authority.offerId",
          "authority.kind",
          "offer.sellerId",
          "offer.propertyId",
        ])
        .forUpdate("authority")
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      if (row.result !== "pending") throw new AppError("WRONG_STEP");
      await trx
        .updateTable("authority")
        .set({ result: body.result, note: body.reason, checkedBy: person.id, checkedAt: now })
        .where("id", "=", id)
        .execute();
      if (row.documentId) await keepUntil(trx, row.documentId);
      await audit(trx, person.id, `authority.${body.result}`, { type: "offer", id: row.offerId }, body.reason, {
        kind: row.kind,
      });
      await notify(trx, row.sellerId, "offers", `authority_${body.result}`, `authority:${id}:decided`, {
        offerId: row.offerId,
        reason: body.reason,
      });
      return { result: body.result, status: await evaluateOffer(trx, row.offerId) };
    });
  });

  app.post("/staff/papers/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("offerPaper")
        .innerJoin("offer", "offer.id", "offerPaper.offerId")
        .where("offerPaper.id", "=", id)
        .where("offerPaper.result", "=", "pending")
        .select(["offer.sellerId", "offer.propertyId", "offerPaper.documentId"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      const saved = await trx
        .updateTable("offerPaper")
        .set({ result: body.result, note: body.reason, decidedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .returning(["id", "kind", "result"])
        .executeTakeFirstOrThrow();
      await sql`select set_document_end(${row.documentId}::uuid, 365)`.execute(trx);
      await audit(trx, person.id, `paper.${body.result}`, { type: "paper", id }, body.reason);
      return saved;
    });
  });

  /** A signal only asks someone to look. Acting on the person is a separate, recorded step. */
  app.post("/staff/signals/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("fraudSignal")
        .where("id", "=", id)
        .where("decidedAt", "is", null)
        .select("accountId")
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.accountId);
      await trx
        .updateTable("fraudSignal")
        .set({ decidedAt: now, decidedBy: person.id, note: body.reason })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, "signal.seen", { type: "account", id: row.accountId }, body.reason, { signal: id });
      return { id };
    });
  });

  /** Staff photos stay with the offer and say who took them. The seller cannot change or remove them. */
  app.post("/staff/site-visits/:id/photos", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const { bytes } = z.object({ bytes: z.int().min(1).max(settings.upload.photo.bytes) }).parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const visit = await trx
        .selectFrom("siteVisit")
        .innerJoin("offer", "offer.id", "siteVisit.offerId")
        .where("siteVisit.id", "=", id)
        .where("siteVisit.visitedAt", "is", null)
        .select(["offer.id as offerId", "offer.sellerId", "offer.propertyId"])
        .executeTakeFirst();
      if (!visit) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, visit.sellerId, visit.propertyId);
      const day = new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" });
      const row = await trx
        .insertInto("media")
        .values({
          offerId: visit.offerId,
          kind: "photo",
          bytes,
          addedBy: person.id,
          position: 50,
          label: `Staff visit, ${day}, staff ${person.id.slice(-6)}`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      return { id: row.id, offset: 0 };
    });
    return reply.status(201).send(saved);
  });

  app.get("/staff/accounts/:id/payments", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const items = await db
      .selectFrom("payment")
      .where("accountId", "=", id)
      .select((eb) => [
        "id",
        "amountPaise",
        "status",
        "createdAt",
        sql<number>`(select coalesce(sum(amount_paise), 0) from refund where payment_id = ${eb.ref("payment.id")} and status != 'failed')`.as(
          "refundedPaise",
        ),
      ])
      .orderBy("createdAt", "desc")
      .limit(50)
      .execute();
    return { items };
  });

  app.post("/staff/corrections/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict.parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("propertyCorrection")
        .where("id", "=", id)
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      await refuseOwnCase(trx, person, row.requestedBy, row.propertyId);
      if (row.result !== "pending") throw new AppError("WRONG_STEP");
      if (body.result === "passed") {
        const { boundary, details, ...plainFields } = row.proposed as { boundary?: Point[]; details?: object } & Record<
          string,
          never
        >;
        await trx
          .updateTable("property")
          .set((eb) => ({
            ...plainFields,
            ...(boundary && {
              boundary: polygonText(boundary),
              boundaryGeojson: JSON.stringify({ type: "Polygon", coordinates: [[...boundary, boundary[0]]] }),
            }),
            ...(details && { details: sql`details || ${JSON.stringify(details)}::jsonb` }),
            updatedAt: now,
            version: eb("version", "+", 1),
          }))
          .where("id", "=", row.propertyId)
          .execute();
      }
      await trx
        .updateTable("propertyCorrection")
        .set({ result: body.result, note: body.reason, decidedBy: person.id, decidedAt: now })
        .where("id", "=", id)
        .execute();
      await audit(trx, person.id, `correction.${body.result}`, { type: "property", id: row.propertyId }, body.reason);
      await notify(trx, row.requestedBy, "offers", `correction_${body.result}`, `correction:${id}`, {
        propertyId: row.propertyId,
        reason: body.reason,
      });
      return { result: body.result };
    });
  });

  app.post("/staff/live-video/:id/complete", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = verdict
      .extend({
        checklist: z.object({
          sellerFaceMatchesIdentity: z.boolean(),
          placeMatchesPin: z.boolean(),
          boundaryShown: z.boolean(),
          nobodyElseInPossession: z.boolean(),
        }),
      })
      .refine(
        (value) => value.result === "failed" || Object.values(value.checklist).every(Boolean),
        "Every point must be yes to pass",
      )
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("liveVideoCheck")
        .innerJoin("offer", "offer.id", "liveVideoCheck.offerId")
        .where("liveVideoCheck.id", "=", id)
        .where("liveVideoCheck.result", "=", "pending")
        .select(["offer.id as offerId", "offer.sellerId", "offer.propertyId"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      await trx
        .updateTable("liveVideoCheck")
        .set({
          result: body.result,
          checklist: JSON.stringify(body.checklist),
          reviewerId: person.id,
          completedAt: now,
        })
        .where("id", "=", id)
        .execute();
      await audit(
        trx,
        person.id,
        `live_video.${body.result}`,
        { type: "offer", id: row.offerId },
        body.reason,
        body.checklist,
      );
      await notify(trx, row.sellerId, "offers", `live_video_${body.result}`, `video:${id}`, {
        offerId: row.offerId,
        reason: body.reason,
      });
      return { result: body.result, status: await evaluateOffer(trx, row.offerId) };
    });
  });

  app.post("/staff/site-visits/:id/complete", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({
        latitude: z.number().min(6).max(38),
        longitude: z.number().min(68).max(98),
        findings: z.string().trim().min(5).max(2000),
      })
      .parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .selectFrom("siteVisit")
        .innerJoin("offer", "offer.id", "siteVisit.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("siteVisit.id", "=", id)
        .where("siteVisit.visitedAt", "is", null)
        .select([
          "offer.id as offerId",
          "offer.sellerId",
          "property.id as propertyId",
          "property.latitude",
          "property.longitude",
        ])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await refuseOwnCase(trx, person, row.sellerId, row.propertyId);
      const metres = Math.round(metresBetween([row.longitude, row.latitude], [body.longitude, body.latitude]));
      await trx
        .updateTable("siteVisit")
        .set({
          staffId: person.id,
          visitedAt: now,
          latitude: body.latitude,
          longitude: body.longitude,
          findings: JSON.stringify({ text: body.findings, metresFromPin: metres }),
        })
        .where("id", "=", id)
        .execute();
      const confirmed = metres <= settings.matchMetres.land;
      if (confirmed) {
        await trx
          .updateTable("property")
          .set({ locationFrom: "site_visit", updatedAt: now })
          .where("id", "=", row.propertyId)
          .execute();
      }
      await audit(trx, person.id, "site_visit.complete", { type: "offer", id: row.offerId }, body.findings, { metres });
      return { metresFromPin: metres, locationConfirmed: confirmed };
    });
  });

  app.post("/staff/data-requests/:id/complete", async (request) => {
    staff(request, "support");
    const { id } = idParam.parse(request.params);
    const body = z.object({ reason }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("dataRequest")
        .set({ completedAt: now })
        .where("id", "=", id)
        .where("completedAt", "is", null)
        .returning(["accountId", "kind"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, `data_request.${row.kind}`, { type: "account", id: row.accountId }, body.reason);
      await notify(trx, row.accountId, "security", "data_request_done", `data:${id}`, { kind: row.kind });
      return { completed: true };
    });
  });

  app.post("/staff/access", async (request, reply) => {
    staff(request, "reviewer");
    const body = z
      .object({
        subjectType: z.enum(["document", "conversation"]),
        subjectId: z.uuid(),
        complaint: z.int().positive().optional(),
        reason: z.string().trim().min(10).max(500),
      })
      .parse(request.body);
    if (body.subjectType === "conversation" && !body.complaint) {
      throw new AppError("BAD_REQUEST", { fields: { complaint: "Private chats open only for a named complaint" } });
    }
    const saved = await change(request, async (trx, person) => {
      const complaint = body.complaint
        ? await trx.selectFrom("complaint").where("number", "=", body.complaint).select("id").executeTakeFirst()
        : undefined;
      if (body.complaint && !complaint) throw new AppError("NOT_FOUND");
      const row = await trx
        .insertInto("staffAccess")
        .values({
          staffId: person.id,
          subjectType: body.subjectType,
          subjectId: body.subjectId,
          complaintId: complaint?.id ?? null,
          reason: body.reason,
          expiresAt: sql`now() + interval '1 hour'`,
        })
        .returning("expiresAt")
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "access.open", { type: body.subjectType, id: body.subjectId }, body.reason, {
        complaint: body.complaint,
      });
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.get("/staff/conversations/:id/messages", async (request) => {
    const person = staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    return asAccount(db, person.id, async (trx) => {
      const items = await trx
        .selectFrom("message")
        .where("conversationId", "=", id)
        .select(["sequence", "senderId", "kind", "body", "warning", "sentAt"])
        .orderBy("sequence", "desc")
        .limit(200)
        .execute();
      if (!items.length) throw new AppError("NOT_FOUND");
      return { items: items.reverse() };
    });
  });

  app.get("/staff/state-rules", async (request) => {
    staff(request, "admin");
    const items = await db
      .selectFrom("stateRuleSet")
      .selectAll()
      .orderBy("stateCode")
      .orderBy("version", "desc")
      .execute();
    return { items };
  });

  app.post("/staff/state-rules", async (request, reply) => {
    staff(request, "admin");
    const body = z
      .object({
        stateCode: z.string().regex(/^[A-Z]{2}$/),
        openToPublic: z.boolean(),
        rules: stateRules,
        sources: z.array(z.object({ title: z.string().min(3), url: z.url(), checkedOn: z.iso.date() })).min(1),
        reviewedBy: z.string().trim().min(3).max(200),
        effectiveFrom: z.iso.date(),
        reason,
      })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const { last } = await trx
        .selectFrom("stateRuleSet")
        .where("stateCode", "=", body.stateCode)
        .select(sql<number>`coalesce(max(version), 0)`.as("last"))
        .executeTakeFirstOrThrow();
      const row = await trx
        .insertInto("stateRuleSet")
        .values({
          stateCode: body.stateCode,
          version: last + 1,
          openToPublic: body.openToPublic,
          rules: JSON.stringify(body.rules),
          sources: JSON.stringify(body.sources),
          reviewedBy: body.reviewedBy,
          effectiveFrom: body.effectiveFrom,
        })
        .returning(["id", "version"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "state_rules.add", { type: "state_rules", id: row.id }, body.reason, {
        state: body.stateCode,
        version: row.version,
      });
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.get("/staff/audit", async (request) => {
    staff(request, "admin");
    const query = z
      .object({
        actor: z.uuid(),
        subject: z.uuid(),
        action: z.string().max(60),
        from: z.iso.date(),
        to: z.iso.date(),
        before: z.coerce.number().int().positive(),
      })
      .partial()
      .parse(request.query);
    const items = await db
      .selectFrom("auditEvent")
      .leftJoin("account", "account.id", "auditEvent.actorId")
      .$if(query.actor !== undefined, (q) => q.where("auditEvent.actorId", "=", query.actor!))
      .$if(query.subject !== undefined, (q) => q.where("auditEvent.subjectId", "=", query.subject!))
      .$if(query.action !== undefined, (q) =>
        q.where("auditEvent.action", "like", `${query.action!.replace(/[%_\\]/g, "\\$&")}%`),
      )
      .$if(query.from !== undefined, (q) =>
        q.where("auditEvent.recordedAt", ">=", new Date(`${query.from}T00:00:00+05:30`)),
      )
      .$if(query.to !== undefined, (q) =>
        q.where("auditEvent.recordedAt", "<", new Date(new Date(`${query.to}T00:00:00+05:30`).getTime() + 86_400_000)),
      )
      .$if(query.before !== undefined, (q) => q.where("auditEvent.id", "<", query.before!))
      .select([
        "auditEvent.id",
        "auditEvent.action",
        "auditEvent.subjectType",
        "auditEvent.subjectId",
        "auditEvent.reason",
        "auditEvent.details",
        "auditEvent.recordedAt",
        "account.displayName as actor",
      ])
      .orderBy("auditEvent.id", "desc")
      .limit(50)
      .execute();
    return { items };
  });
}

/** The paper has done its work. It is deleted later, unless a case holds it. */
const keepUntil = (trx: Trx, documentId: string) =>
  sql`select set_document_end(${documentId}::uuid, ${settings.documentKeepDays}::int)`.execute(trx);
