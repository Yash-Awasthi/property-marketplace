import { type RawBuilder, sql } from "./db.ts";
import type { DB } from "./db-types.ts";
import { KEPT_FILES, settings } from "./settings.ts";

type Condition = RawBuilder<unknown>;

/** In every part `r` is the row in question. */
export interface Part {
  /** Its period is over. */
  due: Condition;
  /** Something still needs it: an order, an open complaint or a dispute. */
  held?: Condition;
  /** Empties these fields and keeps the row. */
  set?: Condition;
  /** An array of the files that go with the row. */
  files?: Condition;
  /** Whose storage the files counted for. */
  owner?: Condition;
}

export type Rule =
  | { keep: string }
  | {
      /** Lives for hours or days, or was deleted before the list existed. It needs no switch. */
      always?: true;
      parts: Part[];
    };

const accountHeld = sql`is_held(r.account_id)`;

/** An order or a complaint that is not decided names this. */
const inCase = (id: Condition): Condition => sql`(
  exists (select 1 from complaint c left join complaint_appeal a on a.complaint_id = c.id
    where c.subject_id = ${id} and (c.resolved_at is null or (a.complaint_id is not null and a.decided_at is null)))
  or exists (select 1 from legal_order l where l.subject_id = ${id} and l.decided_at is null))`;

const offerHeld = (id: Condition): Condition => sql`exists (
  select 1 from offer o join property p on p.id = o.property_id
  where o.id = ${id} and (p.status = 'frozen' or is_held(o.seller_id) or ${inCase(sql`o.id`)} or ${inCase(sql`p.id`)}))`;

const propertyHeld = (id: Condition): Condition => sql`(
  exists (select 1 from property p where p.id = ${id} and p.status = 'frozen') or ${inCase(id)})`;

/** The offer ended a year ago or more. */
const ended = (id: Condition): Condition => sql`exists (
  select 1 from offer o where o.id = ${id} and o.status in ('closed', 'expired', 'removed') and not exists (
    select 1 from offer_event e where e.offer_id = o.id and e.recorded_at > now() - interval '1 year'))`;

/** Sold or removed a while ago. A home that was let is often offered again, so it does not count. */
const gone = (id: Condition): Condition => sql`exists (
  select 1 from offer o where o.id = ${id} and (o.status = 'removed' or o.status = 'closed' and o.closed_reason = 'sold')
    and not exists (select 1 from offer_event e where e.offer_id = o.id
      and e.recorded_at > now() - make_interval(days => ${settings.soldFileDays}::int)))`;

/** The first public photo of the offer. */
const firstPhoto = sql`r.id = (select m.id from media m where m.offer_id = r.offer_id and m.kind = 'photo'
  and m.state = 'ready' order by m.position, m.id limit 1)`;
const smallest = (variants: Condition) =>
  sql`(select v from jsonb_array_elements(${variants}) v order by (v ->> 'width')::int limit 1)`;

const deleted = (id: Condition): Condition =>
  sql`exists (select 1 from account a where a.id = ${id} and a.status = 'deleted')`;

/** A question to customer care is kept for one year after it was closed, or until its account is deleted. */
const careOver = (id: Condition): Condition => sql`exists (
  select 1 from care_request c where c.id = ${id} and (${deleted(sql`c.account_id`)}
    or (c.state = 'closed' and c.updated_at < now() - interval '1 year')))`;
const careHeld = (id: Condition): Condition =>
  sql`exists (select 1 from care_request c where c.id = ${id} and is_held(c.account_id))`;

const yearAfterDeletion = (id: Condition): Condition => sql`exists (
  select 1 from account a where a.id = ${id} and a.status = 'deleted' and a.deleted_at < now() - interval '1 year')`;

const unused = (id: Condition): Condition =>
  sql`not exists (select 1 from session s where s.account_id = ${id} and s.created_at > now() - interval '1 year')`;

const chatHeld = (id: Condition): Condition => sql`(
  exists (select 1 from conversation c where c.id = ${id} and (is_held(c.buyer_id) or is_held(c.seller_id)))
  or exists (select 1 from complaint c left join complaint_appeal a on a.complaint_id = c.id
    where c.conversation_id = ${id} and (c.resolved_at is null or c.resolved_at > now() - interval '1 year'
      or (a.complaint_id is not null and a.decided_at is null))))`;

const complaintOver = (id: Condition): Condition => sql`exists (
  select 1 from complaint c where c.id = ${id} and c.resolved_at < now() - interval '1 year' and not exists (
    select 1 from complaint_appeal a where a.complaint_id = c.id
      and (a.decided_at is null or a.decided_at > now() - interval '1 year')))`;

const complaintHeld = (id: Condition): Condition =>
  sql`exists (select 1 from complaint c where c.id = ${id} and (is_held(c.raised_by) or is_held(coalesce(c.against_id, c.subject_id))))`;

/** Nothing refers to this paper. A chat paper is named only inside its message. */
const unattached = sql`(
  not exists (select 1 from authority x where r.id in (x.document_id, x.reviewed_document_id))
  and not exists (select 1 from offer_paper x where r.id in (x.document_id, x.reviewed_document_id))
  and not exists (select 1 from verification x where r.id in (x.document_id, x.reviewed_document_id))
  and not exists (select 1 from complaint_file x where x.document_id = r.id)
  and (r.kind <> 'chat' or not exists (
    select 1 from message m where m.kind = 'document' and m.details ->> 'documentId' = r.id::text)))`;

const paperHeld = sql`(r.held_for_case is not null or is_held(r.account_id))`;
const paperFiles = sql`array[r.storage_key, 'incoming/' || r.id]`;
const mediaFiles = sql`array['public/' || r.id, 'hidden/' || r.id, 'held/' || r.id, 'incoming/' || r.id]`;
const mediaOwner = sql`coalesce(r.added_by, (select o.seller_id from offer o where o.id = r.offer_id))`;
const sellerHeld = sql`exists (select 1 from offer o where o.id = r.offer_id and is_held(o.seller_id))`;

/** Of a check with an appointment: it is over, and so is the time for which it counted. */
const checkOver = (end: Condition): Condition =>
  sql`greatest(r.expires_at, coalesce(${end}, r.cancelled_at, r.scheduled_at, r.created_at)) < now() - interval '1 year'`;

const chatOver = sql`exists (select 1 from conversation c where c.id = r.conversation_id
  and coalesce(c.last_message_at, c.created_at) < now() - interval '1 year')`;

const simple = (due: Condition, held?: Condition): Rule => ({ parts: [{ due, held }] });
const TAX = "Tax law sets the time. The lawyer confirms it before launch.";
const RECORD = "Proof of what staff decided and who approved it.";
const NOBODY = "Nothing about a person.";

/**
 * How long every table keeps its rows. A row goes before the rows it refers to,
 * so the order matters. A new table must be added here, or a test fails.
 */
export const RULES: Record<keyof DB, Rule> = {
  signInCode: { always: true, parts: [{ due: sql`r.expires_at < now() - interval '1 day'` }] },
  requestKey: { always: true, parts: [{ due: sql`r.created_at < now() - interval '7 days'` }] },
  rateLimit: { always: true, parts: [{ due: sql`r.resets_at < now()` }] },
  passkeyChallenge: { always: true, parts: [{ due: sql`r.expires_at < now()` }] },
  queueClaim: { always: true, parts: [{ due: sql`r.ends_at < now() - interval '1 day'` }] },
  offerView: { always: true, parts: [{ due: sql`r.day < current_date - 2` }] },
  propertyViewer: { keep: "A coded mark that names nobody, so that an account counts once for good." },
  campaignView: { always: true, parts: [{ due: sql`r.day < current_date - 2` }] },
  travelTime: { always: true, parts: [{ due: sql`r.ends_at < now()` }] },
  session: { always: true, parts: [{ due: sql`r.expires_at < now() - interval '1 year'`, held: accountHeld }] },
  securityEvent: { always: true, parts: [{ due: sql`r.recorded_at < now() - interval '1 year'`, held: accountHeld }] },
  staffAccess: simple(sql`r.expires_at < now() - interval '1 year'`),
  bannedContact: { always: true, parts: [{ due: sql`r.ends_at < now()` }] },
  contactChange: simple(
    sql`r.created_at < now() - case when r.waiting_until is null then interval '30 days' else interval '1 year' end`,
    accountHeld,
  ),
  notification: simple(
    sql`(r.read_at < now() - interval '90 days' or r.created_at < now() - interval '1 year')`,
    accountHeld,
  ),

  visitShare: simple(sql`r.expires_at < now() - interval '1 year'`, accountHeld),
  review: simple(
    sql`r.hidden_at < now() - interval '1 year'`,
    sql`(is_held(r.author_id) or is_held(r.subject_id) or ${inCase(sql`r.id`)})`,
  ),
  recording: {
    parts: [
      {
        due: sql`r.delete_after < now()`,
        held: sql`exists (select 1 from call_record k where k.id = r.call_id and ${chatHeld(sql`k.conversation_id`)})`,
        files: sql`array_remove(array[r.storage_key], null)`,
      },
    ],
  },
  phoneCall: simple(
    sql`r.created_at < now() - interval '1 year'`,
    sql`exists (select 1 from call_record k where k.id = r.call_id and ${chatHeld(sql`k.conversation_id`)})`,
  ),
  callRecord: simple(
    sql`r.started_at < now() - interval '1 year' and not exists (select 1 from recording x where x.call_id = r.id)`,
    chatHeld(sql`r.conversation_id`),
  ),
  visit: simple(
    sql`greatest(r.starts_at, r.created_at) < now() - interval '1 year'
      and not exists (select 1 from review x where x.visit_id = r.id)
      and not exists (select 1 from visit_share x where x.visit_id = r.id)`,
    chatHeld(sql`r.conversation_id`),
  ),
  message: {
    always: true,
    parts: [
      {
        due: sql`r.sent_at < now() - interval '1 year' and not exists (
          select 1 from message m where m.conversation_id = r.conversation_id and m.sent_at > now() - interval '1 year')`,
        held: chatHeld(sql`r.conversation_id`),
      },
    ],
  },

  complaintFile: simple(complaintOver(sql`r.complaint_id`), complaintHeld(sql`r.complaint_id`)),
  heldMessage: simple(
    sql`r.created_at < now() - interval '90 days' or ${deleted(sql`r.sender_id`)}`,
    chatHeld(sql`r.conversation_id`),
  ),
  capture: simple(
    sql`(r.sent_at is null and r.expires_at < now() - interval '7 days'
      or exists (select 1 from offer o where o.id = r.offer_id and ${deleted(sql`o.seller_id`)}))
      and not exists (select 1 from capture_file f where f.capture_id = r.id)`,
    sellerHeld,
  ),
  captureFile: {
    parts: [
      {
        due: sql`exists (select 1 from capture c join offer o on o.id = c.offer_id where c.id = r.capture_id
          and (c.expires_at < now() - make_interval(days => ${settings.capture.days}) and c.sent_at is not null
            or c.sent_at is null and c.expires_at < now() - interval '7 days' or ${deleted(sql`o.seller_id`)}))`,
        held: sql`exists (select 1 from capture c join offer o on o.id = c.offer_id where c.id = r.capture_id
          and (is_held(o.seller_id) or exists (select 1 from complaint x
            where x.subject_id in (o.id, o.seller_id) and x.resolved_at is null)))`,
        files: sql`array[r.storage_key]`,
      },
    ],
  },
  careMessage: simple(careOver(sql`r.request_id`), careHeld(sql`r.request_id`)),
  careRequest: simple(
    sql`${careOver(sql`r.id`)} and not exists (select 1 from care_message m where m.request_id = r.id)`,
    careHeld(sql`r.id`),
  ),
  complaintReply: simple(complaintOver(sql`r.complaint_id`), complaintHeld(sql`r.complaint_id`)),
  complaintAppeal: simple(complaintOver(sql`r.complaint_id`), complaintHeld(sql`r.complaint_id`)),
  complaint: simple(
    sql`${complaintOver(sql`r.id`)}
      and not exists (select 1 from complaint x where x.group_id = r.id and x.id <> r.id)
      and not exists (select 1 from complaint_appeal x where x.complaint_id = r.id)
      and not exists (select 1 from complaint_reply x where x.complaint_id = r.id)
      and not exists (select 1 from staff_access x where x.complaint_id = r.id)`,
    complaintHeld(sql`r.id`),
  ),
  leadNote: simple(chatOver, chatHeld(sql`r.conversation_id`)),
  lead: simple(chatOver, chatHeld(sql`r.conversation_id`)),
  conversation: simple(
    sql`coalesce(r.last_message_at, r.created_at) < now() - interval '1 year'
      and not exists (select 1 from message x where x.conversation_id = r.id)
      and not exists (select 1 from call_record x where x.conversation_id = r.id)
      and not exists (select 1 from visit x where x.conversation_id = r.id)
      and not exists (select 1 from complaint x where x.conversation_id = r.id)`,
    chatHeld(sql`r.id`),
  ),

  fraudSignal: simple(
    sql`r.decided_at < now() - interval '1 year'`,
    sql`(is_held(r.account_id) or ${offerHeld(sql`r.offer_id`)})`,
  ),
  matchDecision: simple(
    sql`r.decided_at < now() - interval '1 year'`,
    sql`(${propertyHeld(sql`r.property_id`)} or ${propertyHeld(sql`r.candidate_id`)})`,
  ),
  propertyCorrection: simple(sql`r.decided_at < now() - interval '1 year'`, propertyHeld(sql`r.property_id`)),
  // Trust rests on these, so they stay as long as the account of the seller.
  deal: simple(deleted(sql`r.seller_id`), offerHeld(sql`r.offer_id`)),
  saleReport: simple(
    sql`coalesce(r.answered_at, r.created_at) < now() - interval '1 year'`,
    offerHeld(sql`r.offer_id`),
  ),
  propertySubmission: simple(
    sql`case when r.offer_id is null then r.created_at < now() - interval '1 year' else ${ended(sql`r.offer_id`)} end`,
    sql`(is_held(r.account_id) or ${offerHeld(sql`r.offer_id`)})`,
  ),
  referral: simple(sql`coalesce(r.answered_at, r.created_at) < now() - interval '1 year'`, accountHeld),
  landRecord: simple(sql`r.fetched_at < now() - interval '1 year'`, propertyHeld(sql`r.property_id`)),
  dataRequest: {
    parts: [
      {
        due: sql`r.completed_at < now() - interval '1 year'`,
        held: accountHeld,
        files: sql`array_remove(array[r.file_key], null)`,
      },
    ],
  },
  // The payment itself stays. This is the provider's raw message about it.
  paymentNotice: simple(sql`r.processed_at < now() - interval '1 year'`),

  accountBlock: simple(sql`(${deleted(sql`r.blocker_id`)} or ${deleted(sql`r.blocked_id`)})`),
  accountStorage: simple(deleted(sql`r.account_id`)),
  notificationChoice: simple(deleted(sql`r.account_id`)),
  pushSubscription: simple(deleted(sql`r.account_id`)),
  passkey: simple(deleted(sql`r.account_id`), accountHeld),
  comparisonItem: simple(sql`(${deleted(sql`r.account_id`)} or ${unused(sql`r.account_id`)})`),
  savedProperty: simple(
    sql`(${deleted(sql`r.account_id`)} or (r.saved_at < now() - interval '1 year' and ${unused(sql`r.account_id`)}))`,
    accountHeld,
  ),
  savedSearch: simple(
    sql`(${deleted(sql`r.account_id`)} or (r.created_at < now() - interval '1 year' and ${unused(sql`r.account_id`)}))`,
    accountHeld,
  ),
  stateInterest: simple(
    sql`(${deleted(sql`r.account_id`)} or (r.created_at < now() - interval '1 year' and ${unused(sql`r.account_id`)}))`,
  ),
  nominee: simple(yearAfterDeletion(sql`r.account_id`), accountHeld),
  consent: simple(yearAfterDeletion(sql`r.account_id`), accountHeld),

  organisationInvite: simple(sql`r.ends_at < now() - interval '30 days'`),
  organisationMember: simple(sql`r.left_at < now() - interval '1 year'`, accountHeld),
  organisationSignIn: simple(
    sql`exists (select 1 from organisation o where o.id = r.organisation_id and o.closed_at < now() - interval '30 days')`,
  ),
  partnerEvent: simple(sql`coalesce(r.delivered_at, r.given_up_at) < now() - interval '30 days'`),
  partnerAddress: simple(
    sql`r.ended_at < now() - interval '1 year' and not exists (select 1 from partner_event x where x.address_id = r.id)`,
  ),
  partnerKey: simple(sql`coalesce(r.ended_at, r.ends_at) < now() - interval '1 year'`),
  sellerAnswer: simple(deleted(sql`r.account_id`)),
  localityReview: simple(
    sql`(${deleted(sql`r.author_id`)} or (r.state = 'hidden' and r.decided_at < now() - interval '1 year'))`,
    sql`(is_held(r.author_id) or ${inCase(sql`r.id`)})`,
  ),
  listingImportRow: simple(
    sql`exists (select 1 from listing_import i where i.id = r.import_id
      and coalesce(i.finished_at, i.created_at) < now() - interval '1 year')`,
    sql`exists (select 1 from listing_import i where i.id = r.import_id and is_held(i.account_id))`,
  ),
  listingImport: {
    parts: [
      {
        due: sql`coalesce(r.finished_at, r.created_at) < now() - interval '1 year'
          and not exists (select 1 from listing_import_row x where x.import_id = r.id)`,
        held: accountHeld,
        files: sql`array_remove(array[r.archive_key], null)`,
      },
    ],
  },

  pgRoom: simple(ended(sql`r.offer_id`), offerHeld(sql`r.offer_id`)),
  projectUnitType: simple(ended(sql`r.offer_id`), offerHeld(sql`r.offer_id`)),
  projectRegistration: simple(ended(sql`r.offer_id`), offerHeld(sql`r.offer_id`)),
  offerCheck: simple(ended(sql`r.offer_id`), offerHeld(sql`r.offer_id`)),
  siteVisit: simple(checkOver(sql`r.visited_at`), offerHeld(sql`r.offer_id`)),
  liveVideoCheck: simple(
    sql`${checkOver(sql`r.completed_at`)}
      and not exists (select 1 from call_record x where x.live_video_check_id = r.id)`,
    offerHeld(sql`r.offer_id`),
  ),
  offerPaper: simple(
    sql`${ended(sql`r.offer_id`)} and not exists (select 1 from staff_access x where x.offer_paper_id = r.id)`,
    offerHeld(sql`r.offer_id`),
  ),
  authority: simple(
    sql`${ended(sql`r.offer_id`)} and not exists (select 1 from staff_access x where x.authority_id = r.id)`,
    offerHeld(sql`r.offer_id`),
  ),
  // The last result of each kind stays while the account does.
  verification: simple(
    sql`(${yearAfterDeletion(sql`r.account_id`)} or (
        coalesce(r.revoked_at, r.expires_at, case when r.result <> 'passed' then r.checked_at end) < now() - interval '1 year'
        and exists (select 1 from verification n
          where n.account_id = r.account_id and n.kind = r.kind and (n.created_at, n.id) > (r.created_at, r.id))))
      and not exists (select 1 from staff_access x where x.verification_id = r.id)
      and not exists (select 1 from campaign x where x.rera_verification_id = r.id)`,
    accountHeld,
  ),
  document: {
    always: true,
    parts: [
      {
        // A paper nobody checked has no end date, so its age counts. Papers of a complaint end with it.
        due: sql`coalesce(r.delete_after, case when r.kind <> 'chat' then r.created_at + make_interval(days => ${settings.documentKeepDays}::int) end) < now()
          and r.rejected_reason is distinct from 'deleted_after_checks'
          and not exists (select 1 from complaint_file x where x.document_id = r.id)
          and not exists (
            select 1 from offer o
            where o.id in (
              select offer_id from authority where document_id = r.id
              union select offer_id from offer_paper where document_id = r.id
            ) and (
              o.status in ('draft', 'checking', 'live', 'paused')
              or exists (select 1 from offer_event e where e.offer_id = o.id
                and e.recorded_at > now() - make_interval(days => ${settings.documentKeepDays}::int))))`,
        held: paperHeld,
        set: sql`state = 'rejected', rejected_reason = 'deleted_after_checks', delete_after = null`,
        files: paperFiles,
        owner: sql`r.account_id`,
      },
      {
        due: sql`r.created_at < now() - make_interval(days => ${settings.unusedFileDays}::int) and ${unattached}`,
        held: paperHeld,
        files: paperFiles,
        owner: sql`r.account_id`,
      },
    ],
  },
  media: {
    always: true,
    parts: [
      {
        due: sql`r.state = 'uploading' and r.created_at < now() - make_interval(days => ${settings.unusedFileDays}::int)`,
        files: mediaFiles,
        owner: mediaOwner,
      },
      // What the seller had deleted goes when nothing holds it. What an order removed keeps its line, so the seller knows why.
      {
        due: sql`r.rejected_reason = 'kept_aside'`,
        held: sellerHeld,
        files: mediaFiles,
      },
      {
        due: sql`r.rejected_reason = any(${KEPT_FILES}::text[]) and r.rejected_reason <> 'kept_aside'`,
        held: sellerHeld,
        set: sql`rejected_reason = 'removed'`,
        files: sql`array['held/' || r.id]`,
      },
      {
        due: sql`${gone(sql`r.offer_id`)} and (${firstPhoto}) is not true`,
        held: offerHeld(sql`r.offer_id`),
        files: mediaFiles,
        owner: mediaOwner,
      },
      {
        due: sql`jsonb_array_length(r.variants) > 1 and ${gone(sql`r.offer_id`)} and ${firstPhoto}`,
        held: offerHeld(sql`r.offer_id`),
        set: sql`variants = jsonb_build_array(${smallest(sql`r.variants`)}), bytes = 0`,
        files: sql`array(select 'public/' || r.id || '/' || (v ->> 'width') || '.webp' from jsonb_array_elements(old.variants) v
          where v is distinct from ${smallest(sql`old.variants`)})`,
        owner: mediaOwner,
      },
      {
        due: ended(sql`r.offer_id`),
        held: offerHeld(sql`r.offer_id`),
        files: mediaFiles,
        owner: mediaOwner,
      },
    ],
  },
  projectProgress: simple(ended(sql`r.offer_id`), offerHeld(sql`r.offer_id`)),
  offerDay: simple(sql`r.day < current_date - interval '2 years'`),
  // The monthly prices are counted again from these three, for at most three years back.
  priceHistory: simple(
    sql`r.recorded_at < now() - interval '3 years' and ${ended(sql`r.offer_id`)}`,
    offerHeld(sql`r.offer_id`),
  ),
  offerEvent: simple(
    sql`r.recorded_at < now() - interval '3 years' and ${ended(sql`r.offer_id`)}`,
    offerHeld(sql`r.offer_id`),
  ),
  propertyChange: simple(sql`r.recorded_at < now() - interval '3 years'`, propertyHeld(sql`r.property_id`)),

  // These rows are named by payments, decisions and other people's offers, so only the private parts go.
  offer: {
    parts: [
      { due: sql`r.description <> '' and ${ended(sql`r.id`)}`, held: offerHeld(sql`r.id`), set: sql`description = ''` },
    ],
  },
  property: {
    parts: [
      {
        due: sql`(r.private_unit is not null or r.details #> '{identity,unit}' is not null)
          and r.created_at < now() - interval '1 year'
          and not exists (select 1 from offer x where x.property_id = r.id and not ${ended(sql`x.id`)})`,
        held: propertyHeld(sql`r.id`),
        set: sql`private_unit = null, details = details #- '{identity,unit}'`,
      },
    ],
  },
  // The law asks for one year of records. After that nothing in the row points to a person.
  account: {
    always: true,
    parts: [
      {
        due: sql`r.status = 'deleted' and r.deleted_at < now() - interval '1 year'
          and (r.phone_encrypted is not null or r.email_encrypted is not null)`,
        held: sql`is_held(r.id)`,
        set: sql`phone_encrypted = null, email_encrypted = null`,
      },
    ],
  },

  accountRole: { keep: "Who could do what. The record of decisions is read with it." },
  auditEvent: { keep: RECORD },
  staffApproval: { keep: RECORD },
  stateRuleProposal: { keep: RECORD },
  stateRuleSet: { keep: RECORD },
  propertyMerge: { keep: RECORD },
  placeImport: { keep: RECORD },
  legalOrder: { keep: "Proof that an order was followed." },
  legalHold: { keep: "Proof that an order was followed." },
  dataIncident: { keep: "The register of incidents is shown to the authorities." },
  dataIncidentPerson: { keep: "Proof of who was told of an incident." },
  payment: { keep: TAX },
  refund: { keep: TAX },
  campaign: { keep: TAX },
  business: simple(
    sql`${deleted(sql`r.account_id`)} and not exists (select 1 from campaign c where c.business_id = r.id)`,
    accountHeld,
  ),
  feedback: simple(sql`r.created_at < now() - interval '2 years' or ${deleted(sql`r.account_id`)}`),
  feePrice: { keep: TAX },
  feePlace: { keep: TAX },
  feeOrder: { keep: TAX },
  feeLine: { keep: TAX },
  suggestedPick: { keep: RECORD },
  invoiceSeries: { keep: TAX },
  taxInvoice: { keep: TAX },
  paymentDifference: { keep: TAX },
  campaignDay: { keep: TAX },
  organisation: { keep: "An office, not a person. Old listings and registrations name it." },
  registerLook: simple(sql`r.looked_at < now() - interval '1 year'`),
  searchMiss: simple(sql`r.day < current_date - ${settings.searchMissDays}::int`),
  cityAround: { keep: NOBODY },
  registeredPrice: { keep: NOBODY },
  reportFigure: { keep: NOBODY },
  propertyIdentity: { keep: "Finds the same property again. Without it, duplicates come back." },
  professional: { keep: "A business in our list, not a user." },
  searchRow: { keep: "Made from public offers, and gone with them." },
  searchChange: { always: true, parts: [{ due: sql`r.changed_at < now() - interval '2 days'` }] },
  locality: { keep: NOBODY },
  localityPrice: { keep: NOBODY },
  place: { keep: NOBODY },
  productSetting: { keep: NOBODY },
  schemaMigration: { keep: NOBODY },
  systemRun: { keep: NOBODY },
  trustReport: { keep: NOBODY },
};

export const tableName = (key: string) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
