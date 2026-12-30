import type { FastifyInstance, FastifyRequest } from "fastify";
import type { AliasableExpression } from "kysely";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { videoOf } from "../../advert-video.ts";
import { audit } from "../../audit.ts";
import { asAccount, now, sql, type Trx } from "../../db.ts";
import type { RoleName } from "../../db-types.ts";
import { AppError } from "../../errors.ts";
import { change, type Person, staff } from "../../http.ts";
import { settings } from "../../settings.ts";
import { aboutReader, activeClaim, claimCase, claimedByOther } from "./shared.ts";

/**
 * Every row of a queue names its case, which is what is claimed. The queue is read by
 * rank, then deadline, then key, and the key is different in every row.
 */
type Case = { caseId: string; rank: number; due: Date; key: string };

type Queue = {
  roles: RoleName[];
  rows: (trx: Trx) => AliasableExpression<Case>;
  finish?: (trx: Trx, rows: Case[]) => Promise<object[]>;
  /** `due` is an appointment, so a case with one waits only from then. */
  planned?: boolean;
};

const PAGE = 50;
const NO_DATE = sql<Date>`'9999-01-01'::timestamptz`;
const first = sql<number>`0`;
const lookFirst = (document: string) =>
  sql<number>`case when paper_looks_first(${sql.ref(document)}) then 0 else 1 end`;
const keyOf = (column: string) => sql<string>`${sql.ref(column)}::text`;
const dueAt = (column: string) => sql<Date>`${sql.ref(column)}`;

// A decision after the report settles it, so the row leaves the list.
const reported = sql<boolean>`exists (select 1 from complaint c where c.subject_type = 'business' and c.subject_id = business.id
  and c.resolved_at is null and c.created_at > business.updated_at)`;

const QUEUES: Record<string, Queue> = {
  offers: {
    roles: ["reviewer"],
    rows: (trx) =>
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
            eb.and([
              eb("offerCheck.kind", "=", "media"),
              eb("offerCheck.reason", "in", ["copied_photo", "only_edited_photos"]),
            ]),
            // Without an answer the seller acts first.
            eb.and([eb("offerCheck.kind", "=", "ownership"), eb("offerCheck.reason", "=", "ownership_answers")]),
          ]),
        )
        .select([
          "offerCheck.offerId",
          "offerCheck.kind",
          "offerCheck.reason",
          "offerCheck.hint",
          sql<string | null>`encode(offer_check.evidence, 'hex')`.as("mark"),
          "offerCheck.updatedAt as since",
          "offer.intent",
          "offer.description",
          "offer.tribalLand",
          "offer.ownership",
          "offer.propertyId",
          "property.type",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
          "property.areaSqft",
          "property.details",
          "account.displayName as seller",
          "offerCheck.offerId as caseId",
          first.as("rank"),
          dueAt("offer_check.updated_at").as("due"),
          sql<string>`offer_check.offer_id::text || offer_check.kind`.as("key"),
        ]),
  },
  /** Whole listings: what waits to be public, a sample of those that did not wait, and those of a seller who lost trust. */
  listings: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("offerCheck")
        .innerJoin("offer", "offer.id", "offerCheck.offerId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("offerCheck.kind", "=", "approval")
        .where((eb) =>
          eb.or([
            eb.and([eb("offerCheck.reason", "=", "to_approve"), eb("offer.status", "in", ["checking", "live"])]),
            eb.and([eb("offerCheck.reason", "in", ["sampled", "trust_lost"]), eb("offer.status", "=", "live")]),
          ]),
        )
        .where("offerCheck.decidedBy", "is", null)
        .select([
          "offerCheck.offerId",
          "offerCheck.kind",
          "offerCheck.reason",
          sql<string | null>`encode(offer_check.evidence, 'hex')`.as("mark"),
          "offerCheck.updatedAt as since",
          "offer.propertyId",
          "account.displayName as seller",
          "offerCheck.offerId as caseId",
          // Those that nobody can see yet come first.
          sql<number>`case offer_check.reason when 'to_approve' then 0 else 1 end`.as("rank"),
          dueAt("offer_check.updated_at").as("due"),
          keyOf("offer_check.offer_id").as("key"),
        ]),
    /** The file that made it, when others of the same file wait too. */
    finish: async (trx, rows) => {
      const ids = rows.map((row) => row.caseId);
      if (!ids.length) return rows;
      const { rows: found } = await asSystem(() =>
        sql<{ offerId: string; importId: string; waiting: number }>`
          select r.offer_id, r.import_id, (select count(*)::int from listing_import_row x join offer_check c on c.offer_id = x.offer_id
              join offer o on o.id = x.offer_id
            where x.import_id = r.import_id and o.status = 'checking' and c.kind = 'approval' and c.result = 'pending'
              and c.reason = 'to_approve' and c.decided_by is null) as waiting
          from listing_import_row r where r.offer_id = any(${ids}::uuid[])`.execute(trx),
      );
      return rows.map((row) => {
        const upload = found.find((one) => one.offerId === row.caseId && one.waiting > 1);
        return upload ? { ...row, importId: upload.importId, uploadWaiting: upload.waiting } : row;
      });
    },
  },
  texts: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("offer")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("offer.waitingDescription", "is not", null)
        .where("offer.status", "in", ["checking", "live", "paused"])
        .select([
          "offer.id as offerId",
          "offer.description",
          "offer.waitingDescription",
          "offer.updatedAt as since",
          "property.typedAddress",
          "account.displayName as seller",
          "offer.id as caseId",
          first.as("rank"),
          dueAt("offer.updated_at").as("due"),
          keyOf("offer.id").as("key"),
        ]),
  },
  matches: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("matchDecision")
        .where("outcome", "=", "waiting")
        .select([
          "id",
          "propertyId",
          "candidateId",
          "score",
          "signals",
          "createdAt as since",
          "id as caseId",
          first.as("rank"),
          dueAt("created_at").as("due"),
          keyOf("id").as("key"),
        ]),
    finish: async (trx, rows) => {
      const pairs = rows as (Case & { propertyId: string; candidateId: string })[];
      if (!pairs.length) return [];
      const facts = await trx
        .selectFrom("property")
        .where("id", "in", [...new Set(pairs.flatMap((row) => [row.propertyId, row.candidateId]))])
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
      return pairs.map((row) => ({ ...row, property: by.get(row.propertyId), candidate: by.get(row.candidateId) }));
    },
  },
  verifications: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("verification")
        .innerJoin("account", "account.id", "verification.accountId")
        .where("verification.result", "=", "pending")
        // Still at the supplier, or waiting for the card.
        .where((eb) =>
          eb.or([eb("verification.supplierReference", "is", null), eb("verification.documentId", "is not", null)]),
        )
        .select([
          "verification.level",
          "verification.note as why",
          "verification.checkedBy as firstBy",
          sql<object | null>`(select jsonb_build_object('found', l.found, 'holder', l.holder, 'validTo', l.valid_to,
              'lookedAt', l.looked_at) from register_look l
            where l.number = verification.reference and l.kind = case verification.kind
              when 'rera_agent' then 'agent' when 'rera_project' then 'project' end
            order by l.looked_at desc limit 1)`.as("register"),
          "verification.id",
          "verification.kind",
          "verification.reference",
          "verification.documentId",
          "verification.createdAt as since",
          "account.id as accountId",
          "account.displayName as name",
          sql<string | null>`(select o.name from organisation o where o.id = verification.organisation_id)`.as(
            "office",
          ),
          "verification.id as caseId",
          lookFirst("verification.document_id").as("rank"),
          dueAt("verification.created_at").as("due"),
          keyOf("verification.id").as("key"),
        ]),
  },
  /** Registrations that open listings rest on and that nobody has looked up for a while. */
  registrations: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("verification")
        .innerJoin("account", "account.id", "verification.accountId")
        .where("verification.kind", "in", ["rera_agent", "rera_project"])
        .where("verification.result", "=", "passed")
        .where("verification.revokedAt", "is", null)
        .where(sql<boolean>`coalesce(verification.expires_at > now(), true)`)
        .where(
          sql<boolean>`greatest(verification.checked_at, verification.looked_again_at)
            < now() - make_interval(days => ${settings.registrationDays})`,
        )
        .where(
          sql<boolean>`exists (select 1 from offer o where o.status in ('checking', 'live', 'paused')
            and ((verification.organisation_id is null and o.seller_id = verification.account_id)
              or o.organisation_id = verification.organisation_id))`,
        )
        .select([
          "verification.id",
          "verification.kind",
          "verification.reference",
          "verification.expiresAt",
          sql<Date>`greatest(verification.checked_at, verification.looked_again_at)`.as("since"),
          "account.id as accountId",
          "account.displayName as name",
          sql<string | null>`(select o.name from organisation o where o.id = verification.organisation_id)`.as(
            "office",
          ),
          "verification.id as caseId",
          first.as("rank"),
          sql<Date>`greatest(verification.checked_at, verification.looked_again_at)
            + make_interval(days => ${settings.registrationDays})`.as("due"),
          keyOf("verification.id").as("key"),
        ]),
  },
  "identity-samples": {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("verification")
        .innerJoin("account", "account.id", "verification.accountId")
        .where("verification.sampled", "=", true)
        .where("verification.result", "=", "passed")
        .where("verification.revokedAt", "is", null)
        .where("verification.checkedBy", "is", null)
        .select([
          "verification.id",
          "verification.provider",
          "verification.supplierReference",
          "verification.checkedAt as since",
          "account.id as accountId",
          "account.displayName as name",
          "verification.id as caseId",
          first.as("rank"),
          dueAt("verification.checked_at").as("due"),
          keyOf("verification.id").as("key"),
        ]),
  },
  authority: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("authority")
        .innerJoin("offer", "offer.id", "authority.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("authority.result", "=", "pending")
        .where("authority.revokedAt", "is", null)
        .where((eb) => eb.or([eb("offer.status", "in", ["checking", "live"]), eb("offer.claim", "=", true)]))
        // Consent waits for the owner first. A reviewer is needed only when the owner is not a checked one.
        .where((eb) => eb.or([eb("authority.kind", "!=", "owner_consent"), eb("authority.grantedBy", "is not", null)]))
        .select([
          "authority.id",
          "authority.kind",
          "authority.note",
          "authority.documentId",
          "authority.reference",
          "authority.saysJoint",
          sql<number>`(select count(*)::int from authority s join offer so on so.id = s.offer_id
            where s.document_id = authority.document_id and s.kind = authority.kind and s.id <> authority.id
              and s.result = 'pending' and s.revoked_at is null and so.seller_id = offer.seller_id)`.as("sameWaiting"),
          sql<string[]>`array(select distinct a.display_name from authority t join offer o on o.id = t.offer_id
              join account a on a.id = coalesce(t.granted_by, o.seller_id)
            where o.property_id = property.id and t.kind = 'title' and t.result = 'passed' and t.revoked_at is null
              and t.id <> authority.id and coalesce(t.expires_at > now(), true)
              and (t.granted_by is not null or o.seller_role = 'owner'))`.as("owners"),
          "authority.createdAt as since",
          "offer.id as offerId",
          "offer.sellerRole",
          "property.id as propertyId",
          "property.typedAddress",
          "property.details",
          "account.displayName as seller",
          "authority.id as caseId",
          lookFirst("authority.document_id").as("rank"),
          dueAt("authority.created_at").as("due"),
          keyOf("authority.id").as("key"),
        ]),
  },
  corrections: {
    roles: ["reviewer"],
    rows: (trx) =>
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
          "property.bedrooms",
          "property.boundaryGeojson",
          "property.details",
          "propertyCorrection.id as caseId",
          first.as("rank"),
          dueAt("property_correction.created_at").as("due"),
          keyOf("property_correction.id").as("key"),
        ]),
  },
  "live-video": {
    roles: ["reviewer"],
    planned: true,
    rows: (trx) =>
      trx
        .selectFrom("liveVideoCheck")
        .innerJoin("offer", "offer.id", "liveVideoCheck.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("liveVideoCheck.result", "=", "pending")
        .where("liveVideoCheck.cancelledAt", "is", null)
        .select([
          "liveVideoCheck.id",
          "liveVideoCheck.scheduledAt",
          "liveVideoCheck.proposedTimes",
          "liveVideoCheck.acceptedAt",
          "liveVideoCheck.createdAt as since",
          "offer.id as offerId",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
          "account.displayName as seller",
          "liveVideoCheck.id as caseId",
          first.as("rank"),
          sql<Date>`coalesce(live_video_check.scheduled_at, ${NO_DATE})`.as("due"),
          keyOf("live_video_check.id").as("key"),
        ]),
  },
  "site-visits": {
    roles: ["reviewer"],
    planned: true,
    rows: (trx) =>
      trx
        .selectFrom("siteVisit")
        .innerJoin("offer", "offer.id", "siteVisit.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("siteVisit.visitedAt", "is", null)
        .where("siteVisit.cancelledAt", "is", null)
        .select([
          "siteVisit.id",
          "siteVisit.scheduledAt",
          "siteVisit.proposedTimes",
          "siteVisit.acceptedAt",
          "siteVisit.createdAt as since",
          // Entered by hand: another person must confirm the place.
          sql<string | null>`site_visit.findings -> 'waiting' ->> 'staffId'`.as("waitsForSecond"),
          "offer.id as offerId",
          "property.typedAddress",
          "property.latitude",
          "property.longitude",
          "siteVisit.id as caseId",
          first.as("rank"),
          sql<Date>`coalesce(site_visit.scheduled_at, ${NO_DATE})`.as("due"),
          keyOf("site_visit.id").as("key"),
        ]),
  },
  complaints: {
    roles: ["reviewer", "support"],
    rows: (trx) =>
      trx
        .selectFrom("complaint")
        // Reports about one thing are one case: the first one due.
        .where("groupId", "is", null)
        .where("resolvedAt", "is", null)
        .where(sql<boolean>`not ${aboutReader}`)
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
          "id as caseId",
          first.as("rank"),
          sql<Date>`least(resolve_by, case when acknowledged_at is null then acknowledge_by end)`.as("due"),
          keyOf("id").as("key"),
        ]),
  },
  appeals: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("complaintAppeal")
        .innerJoin("complaint", "complaint.id", "complaintAppeal.complaintId")
        .where("complaintAppeal.decidedAt", "is", null)
        .where(sql<boolean>`not ${aboutReader}`)
        .select([
          "complaint.number",
          "complaint.category",
          "complaint.subjectType",
          "complaint.subjectId",
          "complaint.outcome",
          "complaint.aboutDecision",
          "complaintAppeal.reason",
          "complaintAppeal.firstReviewer",
          "complaintAppeal.createdAt as since",
          "complaintAppeal.complaintId as caseId",
          first.as("rank"),
          dueAt("complaint_appeal.created_at").as("due"),
          keyOf("complaint_appeal.complaint_id").as("key"),
        ]),
  },
  "data-requests": {
    roles: ["support"],
    rows: (trx) =>
      trx
        .selectFrom("dataRequest")
        .where("completedAt", "is", null)
        // Copies and deletions end by themselves.
        .where("kind", "in", ["correct", "nominate"])
        .select([
          "id",
          "accountId",
          "kind",
          "details",
          "createdAt as since",
          "dueAt",
          "id as caseId",
          first.as("rank"),
          dueAt("due_at").as("due"),
          keyOf("id").as("key"),
        ]),
  },
  papers: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("offerPaper")
        .innerJoin("offer", "offer.id", "offerPaper.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .innerJoin("account", "account.id", "offer.sellerId")
        .where("offerPaper.result", "=", "pending")
        .where((eb) =>
          eb.or([eb("offer.status", "in", ["checking", "live", "paused"]), eb("offerPaper.kind", "=", "deal")]),
        )
        .select([
          "offerPaper.id",
          "offerPaper.kind",
          sql<{ en: string; hi: string } | null>`(select jsonb_build_object('en', p ->> 'en', 'hi', p ->> 'hi')
            from state_rule_set r, jsonb_array_elements(r.rules -> 'papers') p
            where r.state_code = property.state_code and p ->> 'kind' = offer_paper.kind
            order by r.version desc limit 1)`.as("paperName"),
          "offerPaper.documentId",
          "offerPaper.createdAt as since",
          "offer.propertyId",
          "property.typedAddress",
          "property.details",
          "account.displayName as seller",
          "offerPaper.id as caseId",
          lookFirst("offer_paper.document_id").as("rank"),
          dueAt("offer_paper.created_at").as("due"),
          keyOf("offer_paper.id").as("key"),
        ]),
  },
  signals: {
    roles: ["reviewer"],
    rows: (trx) =>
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
          "fraudSignal.score",
          "fraudSignal.createdAt as since",
          "account.displayName as name",
          "fraudSignal.id as caseId",
          first.as("rank"),
          dueAt("fraud_signal.created_at").as("due"),
          keyOf("fraud_signal.id").as("key"),
        ]),
  },
  campaigns: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("campaign")
        .innerJoin("account", "account.id", "campaign.accountId")
        .leftJoin("offer", "offer.id", "campaign.offerId")
        .leftJoin("property", "property.id", "offer.propertyId")
        .leftJoin("business", "business.id", "campaign.businessId")
        .where("campaign.status", "=", "checking")
        .select([
          "campaign.id",
          "campaign.headline",
          "campaign.body",
          "campaign.picture",
          "campaign.videoId",
          "campaign.videoState",
          "campaign.opens",
          "campaign.area",
          "business.name as business",
          "business.state as businessState",
          "campaign.budgetPaise",
          "campaign.isProject",
          "campaign.startsAt as since",
          "campaign.endsAt",
          "property.id as propertyId",
          "property.typedAddress",
          "offer.description",
          "account.displayName as seller",
          "campaign.id as caseId",
          first.as("rank"),
          sql<Date>`coalesce(campaign.starts_at, ${NO_DATE})`.as("due"),
          keyOf("campaign.id").as("key"),
        ]),
    finish: async (_trx, rows) =>
      rows.map((row) => {
        const { videoId, videoState, ...shown } = row as Case & { videoId: string | null; videoState: string | null };
        return { ...shown, videoState, video: videoOf({ videoId, videoState }) };
      }),
  },
  feedback: {
    roles: ["support"],
    rows: (trx) =>
      trx
        .selectFrom("feedback")
        .leftJoin("account", "account.id", "feedback.accountId")
        .where("feedback.state", "=", "new")
        .select([
          "feedback.id",
          "feedback.rating",
          "feedback.body",
          "feedback.page",
          "feedback.accountId",
          "account.displayName as person",
          "feedback.createdAt as since",
          "feedback.id as caseId",
          first.as("rank"),
          "feedback.createdAt as due",
          keyOf("feedback.id").as("key"),
        ]),
  },
  // Sellers whose paid days end soon or ended lately, the first end first.
  "fee-calls": {
    roles: ["support"],
    rows: (trx) =>
      trx
        .selectFrom("feePlace")
        .innerJoin("account", "account.id", "feePlace.accountId")
        .innerJoin("offer", "offer.id", "feePlace.offerId")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("feePlace.endedAt", "is", null)
        .where("feePlace.stoppedAt", "is", null)
        .where("feePlace.calledAt", "is", null)
        .where("offer.status", "in", ["checking", "live", "paused"])
        .where(
          sql<boolean>`fee_place.paid_until between now() - interval '30 days' and now() + interval '10 days' and fee_start() is not null
            and fee_costs(offer.property_id, offer.intent, offer.price_paise, greatest(now(), fee_place.paid_until))`,
        )
        .select([
          "feePlace.id",
          "feePlace.accountId",
          "account.displayName as person",
          "property.typedAddress",
          "feePlace.sponsored",
          "feePlace.paidUntil",
          "feePlace.paidUntil as since",
          "feePlace.id as caseId",
          first.as("rank"),
          sql<Date>`fee_place.paid_until`.as("due"),
          keyOf("feePlace.id").as("key"),
        ]),
  },
  businesses: {
    roles: ["admin"],
    rows: (trx) =>
      trx
        .selectFrom("business")
        .innerJoin("account", "account.id", "business.accountId")
        .where((eb) =>
          eb.or([
            eb("business.state", "=", "checking"),
            eb.and([eb("business.state", "=", "approved"), reported]),
            eb.and([
              eb("business.state", "=", "approved"),
              eb("business.website", "is not", null),
              eb(
                "business.websiteSeenAt",
                "<",
                sql<Date>`now() - make_interval(days => ${settings.localAdverts.websiteDays})`,
              ),
            ]),
          ]),
        )
        .select([
          "business.id",
          "business.name",
          "business.category",
          "business.about",
          "business.website",
          "business.phone",
          "business.latitude",
          "business.longitude",
          "business.state",
          "business.accountId",
          reported.as("reported"),
          "account.displayName as person",
          "business.updatedAt as since",
          "business.id as caseId",
          first.as("rank"),
          sql<Date>`business.updated_at`.as("due"),
          keyOf("business.id").as("key"),
        ]),
  },
  "held-messages": {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("heldMessage")
        .innerJoin("account", "account.id", "heldMessage.senderId")
        .where("heldMessage.state", "in", ["review", "sample"])
        .select([
          "heldMessage.id",
          "heldMessage.body",
          "heldMessage.reason",
          "heldMessage.state",
          "heldMessage.senderId as accountId",
          "account.displayName as name",
          sql<number>`(select count(*)::int from held_message m where m.sender_id = held_message.sender_id and m.state = 'confirmed')`.as(
            "confirmed",
          ),
          "heldMessage.createdAt as since",
          "heldMessage.id as caseId",
          // One that its sender asked about goes before a sample of what was delivered.
          sql<number>`(held_message.state = 'sample')::int`.as("rank"),
          sql<Date>`coalesce(held_message.asked_at, held_message.created_at)`.as("due"),
          keyOf("held_message.id").as("key"),
        ]),
  },
  care: {
    roles: ["support", "reviewer"],
    // A call waits for its time, a question from when it was last written to.
    planned: true,
    rows: (trx) =>
      trx
        .selectFrom("careRequest")
        .innerJoin("account", "account.id", "careRequest.accountId")
        .where("careRequest.state", "=", "open")
        .select([
          "careRequest.id",
          "careRequest.number",
          "careRequest.kind",
          "careRequest.topic",
          "careRequest.subject",
          "careRequest.offerId",
          "careRequest.accountId",
          "careRequest.callAt",
          "careRequest.createdAt as since",
          "account.displayName as name",
          "careRequest.id as caseId",
          first.as("rank"),
          sql<Date>`coalesce(care_request.call_at, care_request.updated_at)`.as("due"),
          keyOf("care_request.id").as("key"),
        ]),
  },
  "place-reviews": {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("localityReview")
        .innerJoin("account", "account.id", "localityReview.authorId")
        .innerJoin("locality", "locality.id", "localityReview.localityId")
        .where("localityReview.state", "=", "waiting")
        .select([
          "localityReview.id",
          "localityReview.localityId",
          "localityReview.water",
          "localityReview.power",
          "localityReview.noise",
          "localityReview.roads",
          "localityReview.safety",
          "localityReview.transport",
          "localityReview.body",
          "localityReview.lives",
          "localityReview.fromYear",
          "localityReview.toYear",
          "localityReview.knownBy",
          "localityReview.createdAt as since",
          "locality.nameEn",
          "locality.nameHi",
          "account.displayName as author",
          "localityReview.id as caseId",
          first.as("rank"),
          dueAt("locality_review.created_at").as("due"),
          keyOf("locality_review.id").as("key"),
        ]),
  },
  "land-records": {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("landRecord")
        .innerJoin("property", "property.id", "landRecord.propertyId")
        .where("landRecord.differences", "is not", null)
        .where(sql<boolean>`land_record.differences <> '{}'::jsonb`)
        .where("landRecord.lookedAt", "is", null)
        // Asked again: only the newest answer is a case.
        .where(
          sql<boolean>`not exists (select 1 from land_record later
            where later.property_id = land_record.property_id and later.fetched_at > land_record.fetched_at)`,
        )
        .select([
          "landRecord.id",
          "landRecord.differences",
          "landRecord.record",
          "landRecord.source",
          "landRecord.recordedOn",
          "landRecord.fetchedAt as since",
          "property.id as propertyId",
          "property.typedAddress",
          "property.areaSqft",
          "landRecord.id as caseId",
          first.as("rank"),
          dueAt("land_record.fetched_at").as("due"),
          keyOf("land_record.id").as("key"),
        ]),
  },
  approvals: {
    roles: ["reviewer"],
    rows: (trx) =>
      trx
        .selectFrom("staffApproval")
        .innerJoin("account", "account.id", "staffApproval.requestedBy")
        .where("staffApproval.decision", "is", null)
        .where("staffApproval.endsAt", ">", now)
        .select([
          "staffApproval.id",
          "staffApproval.action",
          "staffApproval.subjectType",
          "staffApproval.subjectId",
          "staffApproval.reason",
          "staffApproval.requestedBy",
          "staffApproval.createdAt as since",
          "account.displayName as requester",
          "staffApproval.id as caseId",
          first.as("rank"),
          dueAt("staff_approval.created_at").as("due"),
          keyOf("staff_approval.id").as("key"),
        ]),
  },
};

/** How many cases of each queue wait, and for how many hours the oldest has, 0 for an empty one. */
export async function waitingWork(trx: Trx): Promise<Record<string, { cases: number; hours: number }>> {
  const all = Object.entries(QUEUES);
  const found = await trx
    .selectNoFrom(() =>
      all.map(([, queue], index) => {
        const since = queue.planned ? sql`case when q.due < ${NO_DATE} then q.due else q.since end` : sql`q.since`;
        return trx
          .selectFrom(queue.rows(trx).as("q"))
          .select(
            sql<{ cases: number; hours: number }>`json_build_object('cases', count(*),
              'hours', coalesce(greatest(extract(epoch from now() - min(${since})) / 3600, 0), 0)::float)`.as("h"),
          )
          .as(`q${index}`);
      }),
    )
    .executeTakeFirstOrThrow();
  const values = found as unknown as Record<string, { cases: number; hours: number }>;
  return Object.fromEntries(all.map(([name], index) => [name, values[`q${index}`]!]));
}

const queueOf = (name: string) => (Object.hasOwn(QUEUES, name) ? QUEUES[name] : undefined);

const cursor = z.tuple([
  z.int(),
  z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?[+-][\d:]+$/),
  z.string().max(100),
]);

function readCursor(text: string) {
  try {
    return cursor.parse(JSON.parse(Buffer.from(text, "base64url").toString()));
  } catch {
    throw new AppError("BAD_REQUEST", { fields: { after: "Unknown page" }, problems: { after: { code: "wrong" } } });
  }
}

/** Queues whose rows are about a listing, so they can be read by its price and city. */
const OF_LISTINGS = ["offers", "listings", "texts", "authority", "live-video", "site-visits"];
const ordered = z.object({
  after: z.string().max(300).optional(),
  sort: z.enum(["oldest", "price"]).default("oldest"),
  city: z.uuid().optional(),
});

async function readPage(
  trx: Trx,
  name: string,
  queue: Queue,
  after: ReturnType<typeof readCursor> | undefined,
  { sort, city }: z.infer<typeof ordered>,
) {
  // The highest price comes first when its negative is counted up, so the cursor stays the same.
  const rank =
    sort === "price"
      ? sql<number>`(select -o.price_paise from offer o where o.id = q.offer_id)::float8`
      : sql<number>`q.rank::float8`;
  const found = await trx
    .selectFrom(queue.rows(trx).as("q"))
    .leftJoin("queueClaim", (join) =>
      join
        .on("queueClaim.queue", "=", name)
        .onRef("queueClaim.caseId", "=", "q.caseId")
        .on("queueClaim.endsAt", ">", now),
    )
    .leftJoin("account as holder", "holder.id", "queueClaim.staffId")
    .selectAll("q")
    .select([
      "queueClaim.staffId as claimedBy",
      "holder.displayName as claimedByName",
      "queueClaim.endsAt as claimedUntil",
      // As text, because a Date loses the microseconds and the next page would repeat rows.
      sql<string>`q.due::text`.as("at"),
      rank.as("place"),
    ])
    .$if(city !== undefined, (query) =>
      query.where(
        sql<boolean>`exists (select 1 from offer o join property p on p.id = o.property_id join locality l on l.id = p.locality_id
          where o.id = q.offer_id and coalesce(l.parent_id, l.id) = ${city})`,
      ),
    )
    .$if(after !== undefined, (query) =>
      query.where(
        sql<boolean>`(${rank}, q.due, q.key) > (${after![0]}::float8, ${after![1]}::timestamptz, ${after![2]})`,
      ),
    )
    .orderBy(rank)
    .orderBy("q.due")
    .orderBy("q.key")
    .limit(PAGE + 1)
    .execute();
  const shown = found.slice(0, PAGE);
  const last = shown.at(-1);
  const next =
    found.length > PAGE && last
      ? Buffer.from(JSON.stringify([last.place, last.at, last.key])).toString("base64url")
      : null;
  const rows = shown.map(({ at: _at, place: _place, ...row }) => row);
  const full = queue.finish ? await queue.finish(trx, rows) : rows;
  return { items: full.map((row) => ({ ...row, rank: undefined, key: undefined })), next };
}

async function inQueue(trx: Trx, queue: Queue, caseId: string) {
  const found = await trx
    .selectFrom(queue.rows(trx).as("q"))
    .where("q.caseId", "=", caseId)
    .select("q.caseId")
    .limit(1)
    .executeTakeFirst();
  if (!found) throw new AppError("NOT_FOUND");
}

const caseParams = z.object({ name: z.string(), id: z.uuid() });

function claimant(request: FastifyRequest): { person: Person; name: string; id: string; queue: Queue } {
  const { name, id } = caseParams.parse(request.params);
  const queue = queueOf(name);
  if (!queue) throw new AppError("NOT_FOUND");
  return { person: staff(request, ...queue.roles), name, id, queue };
}

export function queues(app: FastifyInstance) {
  const { db } = app;

  /** A case that a colleague holds is not decided by somebody else. */
  app.addHook("preHandler", async (request) => {
    const { person, method, routeOptions } = request;
    if (method !== "POST" || !person?.roles.length) return;
    const name = routeOptions.url?.match(/\/staff\/([a-z-]+)\/:id(\/[a-z-]+)?$/)?.[1];
    if (!name || !queueOf(name)) return;
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const claim = await activeClaim(db as unknown as Trx, name, id);
    if (claim && claim.staffId !== person.id) throw claimedByOther(claim);
  });

  app.get("/staff/queues", async (request) => {
    const person = staff(request, "reviewer", "support");
    const allowed = Object.entries(QUEUES).filter(
      ([, queue]) => person.roles.includes("admin") || queue.roles.some((role) => person.roles.includes(role)),
    );
    const counts = await asAccount(db, person.id, (trx) =>
      trx
        .selectNoFrom(() =>
          allowed.map(([, queue], index) =>
            trx.selectFrom(queue.rows(trx).as("q")).select(sql<number>`count(*)::int`.as("n")).as(`q${index}`),
          ),
        )
        .executeTakeFirstOrThrow(),
    );
    const values = counts as Record<string, number>;
    return { items: allowed.map(([name], index) => ({ name, waiting: values[`q${index}`]! })) };
  });

  app.get("/staff/queues/:name", async (request) => {
    const { name } = z.object({ name: z.string() }).parse(request.params);
    const queue = queueOf(name);
    if (!queue) throw new AppError("NOT_FOUND");
    const person = staff(request, ...queue.roles);
    const asked = ordered.parse(request.query);
    const { after } = asked;
    if ((asked.sort !== "oldest" || asked.city) && !OF_LISTINGS.includes(name)) throw new AppError("BAD_REQUEST");
    const from = after === undefined ? undefined : readCursor(after);
    return asAccount(db, person.id, async (trx) => {
      await audit(trx, person.id, "queue.read", { type: "queue", id: null }, null, { queue: name });
      return readPage(trx, name, queue, from, asked);
    });
  });

  app.post("/staff/queues/:name/:id/claim", async (request) => {
    const { name, id, queue } = claimant(request);
    const { takeOver } = z.object({ takeOver: z.boolean().default(false) }).parse(request.body ?? {});
    return change(request, async (trx, person) => {
      if (takeOver && !person.roles.includes("admin")) throw new AppError("NOT_ALLOWED");
      await inQueue(trx, queue, id);
      return claimCase(trx, person, name, id, takeOver);
    });
  });

  app.delete("/staff/queues/:name/:id/claim", async (request, reply) => {
    const { name, id } = claimant(request);
    await change(request, async (trx, person) => {
      const claim = await activeClaim(trx, name, id);
      if (claim && claim.staffId !== person.id && !person.roles.includes("admin")) throw claimedByOther(claim);
      await trx
        .deleteFrom("queueClaim")
        .where("queue", "=", name)
        .where("caseId", "=", id)
        .$if(!person.roles.includes("admin"), (query) => query.where("staffId", "=", person.id))
        .execute();
    });
    return reply.status(204).send();
  });
}
