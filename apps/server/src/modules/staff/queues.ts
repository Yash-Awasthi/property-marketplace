import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sql, type Trx } from "../../db.ts";
import type { RoleName } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { staff } from "../../http.ts";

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

export function queues(app: FastifyInstance) {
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
}
