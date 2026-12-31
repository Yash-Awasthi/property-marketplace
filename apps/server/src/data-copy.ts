/**
 * The copy of a person's data. Every table is here with what is given from it, or why nothing is.
 * A new table must be added, or a test fails.
 */
import { decrypt, decryptFile, encryptFile } from "./crypto.ts";
import { asAccount, type Db, now, type RawBuilder, sql, type Trx } from "./db.ts";
import type { DB } from "./db-types.ts";
import { load, remove, save, size } from "./files.ts";
import { notify } from "./notify.ts";
import { isMissing } from "./object-store.ts";
import { tableName } from "./retention.ts";

type Condition = RawBuilder<unknown>;
type Words = { en: string; hi: string };

interface Given {
  /** The name in the file. */
  as: string;
  columns: string;
  /** In the condition `r` is the row in question. */
  where: (me: string) => Condition;
  /** True in a column `mine` when this column names the person. */
  mine?: string;
  mineAs?: string;
  /** Only the background job may read it. */
  job?: true;
}
export type Part = Given | { left: Words } | { as: "account" };

const left = (en: string, hi: string): Part => ({ left: { en, hi } });
const NOTHING = left("Nothing here is about a person.", "इसमें किसी व्यक्ति के बारे में कुछ नहीं है।");
const SHORT = left(
  "Codes and counters that protect signing in and pages. They are deleted within days.",
  "साइन-इन और पेजों की सुरक्षा के कोड और गिनती। ये कुछ दिनों में मिट जाते हैं।",
);
const STAFF = left(
  "Records of staff work and of how decisions were checked. Your requests and their results are given.",
  "कर्मचारियों के काम और फ़ैसलों की जाँच का रिकॉर्ड। आपके अनुरोध और उनके नतीजे दिए गए हैं।",
);
const LEGAL = left(
  "Records about legal orders. The law does not always let us say whether there is one.",
  "कानूनी आदेशों का रिकॉर्ड। कानून हमेशा यह बताने की अनुमति नहीं देता कि कोई आदेश है या नहीं।",
);
const FRAUD = left(
  "Signals used to find fraud and matching properties. Showing them would help fraud, and they name other people.",
  "धोखाधड़ी और मिलती-जुलती संपत्तियाँ पकड़ने के संकेत। इन्हें दिखाने से धोखा आसान होगा, और इनमें दूसरे लोगों के नाम हैं।",
);

const own = (column: string) => (me: string) => sql`r.${sql.raw(column)} = ${me}`;
const account = own("account_id");
const myOffers = (me: string) => sql`(select id from offer where seller_id = ${me})`;
const myChats = (me: string) => sql`(select id from conversation where buyer_id = ${me} or seller_id = ${me})`;
const ofMyOffer = (me: string) => sql`r.offer_id in ${myOffers(me)}`;
const either = (a: string, b: string) => (me: string) => sql`(r.${sql.raw(a)} = ${me} or r.${sql.raw(b)} = ${me})`;
const give = (as: string, columns: string, where: Given["where"], more: Partial<Given> = {}): Part => ({
  as,
  columns,
  where,
  ...more,
});

const PROGRAMS = left(
  "Records of the programs an office connects. Your listings and chats are given.",
  "दफ़्तर के जोड़े हुए प्रोग्रामों का रिकॉर्ड। आपके प्रस्ताव और बातचीत दी गई हैं।",
);
const myCampaigns = (me: string) => sql`r.campaign_id in (select id from campaign where account_id = ${me})`;

export const DOWNLOAD: Record<keyof DB, Part> = {
  account: { as: "account" },
  accountBlock: give("blocks", "r.blocked_id, r.created_at", own("blocker_id")),
  accountRole: give("roles", "r.role, r.granted_at", account),
  accountStorage: give("storage", "r.bytes, r.day, r.day_bytes", account),
  auditEvent: give("actions", "r.action, r.subject_type, r.recorded_at", own("actor_id")),
  authority: give(
    "authorities",
    "r.id, r.offer_id, r.kind, r.result, r.note, r.checked_at, r.expires_at, r.revoked_at, r.revoke_reason, r.sold_at, r.says_joint, r.joint, r.price_low_paise, r.price_high_paise, r.asked_price_paise, r.created_at",
    (me) => sql`(${ofMyOffer(me)} or r.granted_by = ${me})`,
  ),
  bannedContact: left(
    "A coded mark of the number or email of a banned account that was deleted. It is not part of any open account.",
    "हटाए गए प्रतिबंधित खाते के नंबर या ईमेल का कोडित निशान। यह किसी चालू खाते का हिस्सा नहीं है।",
  ),
  callRecord: give(
    "calls",
    "r.id, r.conversation_id, r.live_video_check_id, r.medium, r.outcome, r.started_at, r.ended_at",
    (me) => sql`(r.conversation_id in ${myChats(me)}
      or r.live_video_check_id in (select id from live_video_check where offer_id in ${myOffers(me)}))`,
    { mine: "started_by" },
  ),
  business: give(
    "business",
    "r.id, r.name, r.category, r.about, r.website, r.phone, r.latitude, r.longitude, r.state, r.reason, r.created_at, r.updated_at",
    account,
  ),
  campaign: give(
    "campaigns",
    `r.id, r.offer_id, r.business_id, r.headline, r.body, r.opens, r.picture, r.area, r.budget_paise, r.daily_paise,
     r.spent_paise, r.status, r.starts_at, r.ends_at`,
    account,
  ),
  campaignDay: give("campaignDays", "r.campaign_id, r.day, r.views, r.clicks, r.contacts, r.spent_paise", myCampaigns),
  campaignView: left(
    "Coded marks for counting the views of adverts once. They are deleted after two days.",
    "विज्ञापन के व्यू एक बार गिनने के कोड वाले निशान। ये दो दिन बाद मिट जाते हैं।",
  ),
  comparisonItem: give("comparison", "r.slot, r.property_id", account),
  capture: give("captures", "r.offer_id, r.created_at, r.sent_at", own("made_by")),
  captureFile: give(
    "captureFiles",
    "r.capture_id, r.kind, r.latitude, r.longitude, r.accuracy_m, r.created_at",
    (me) => sql`r.capture_id in (select id from capture where made_by = ${me})`,
  ),
  heldMessage: give("heldMessages", "r.conversation_id, r.body, r.reason, r.state, r.created_at", own("sender_id")),
  careRequest: give(
    "careRequests",
    "r.id, r.number, r.kind, r.topic, r.subject, r.offer_id, r.state, r.call_at, r.created_at, r.updated_at",
    own("account_id"),
  ),
  careMessage: give(
    "careMessages",
    "r.request_id, r.from_staff, r.body, r.created_at",
    (me) => sql`r.request_id in (select id from care_request where account_id = ${me})`,
  ),
  complaint: give(
    "complaints",
    "r.id, r.number, r.category, r.subject_type, r.subject_id, r.description, r.created_at, r.acknowledged_at, r.resolved_at, r.outcome",
    own("raised_by"),
  ),
  complaintAppeal: give("appeals", "r.complaint_id, r.reason, r.outcome, r.created_at, r.decided_at", own("raised_by")),
  complaintFile: give(
    "complaintFiles",
    "r.complaint_id, r.document_id, r.created_at",
    (me) => sql`r.complaint_id in (select id from complaint where raised_by = ${me})`,
  ),
  complaintReply: give(
    "complaintReplies",
    "r.complaint_id, r.body, r.created_at",
    (me) => sql`(r.author_id = ${me} or r.complaint_id in (select id from complaint where raised_by = ${me}))`,
    { mine: "author_id" },
  ),
  consent: give("consents", "r.purpose, r.given, r.notice_version, r.language, r.recorded_at", account),
  contactChange: give(
    "contactChanges",
    "r.kind, r.new_encrypted, r.created_at, r.confirmed_at, r.waiting_until, r.stopped_at, r.done_at",
    account,
  ),
  conversation: give(
    "chats",
    "r.id, r.offer_id, r.created_at, r.last_message_at, r.closed_at",
    either("buyer_id", "seller_id"),
    { mine: "seller_id", mineAs: "as_seller" },
  ),
  dataIncident: left(
    "The register of incidents. What was told to you is under incidents.",
    "घटनाओं का रजिस्टर। आपको जो बताया गया वह घटनाओं के हिस्से में है।",
  ),
  dataIncidentPerson: give(
    "incidents",
    `(select i.message_en from data_incident i where i.id = r.incident_id) as message_en,
     (select i.message_hi from data_incident i where i.id = r.incident_id) as message_hi, r.told_at`,
    (me) => sql`r.account_id = ${me} and r.told_at is not null`,
    { job: true },
  ),
  dataRequest: give(
    "dataRequests",
    "r.id, r.kind, r.details, r.created_at, r.due_at, r.completed_at, r.result, r.note",
    account,
  ),
  document: give(
    "papers",
    "r.id, r.kind, r.state, r.rejected_reason, r.content_type, r.bytes, r.created_at, r.delete_after, r.storage_key",
    account,
  ),
  fraudSignal: FRAUD,
  invoiceSeries: NOTHING,
  landRecord: left(
    "Copies of public land records. They are not about your account.",
    "सार्वजनिक भूमि अभिलेखों की प्रतियाँ। ये आपके खाते के बारे में नहीं हैं।",
  ),
  lead: give(
    "enquiries",
    "r.conversation_id, r.state, r.closed_reason, r.changed_at",
    (me) => sql`r.conversation_id in (select id from conversation where seller_id = ${me})`,
  ),
  leadNote: give("enquiryNotes", "r.conversation_id, r.body, r.remind_at, r.done_at, r.created_at", own("author_id")),
  legalHold: LEGAL,
  legalOrder: LEGAL,
  listingImport: give("imports", "r.id, r.file_name, r.state, r.rows_total, r.rows_wrong, r.created_at", account),
  listingImportRow: give(
    "importRows",
    "r.import_id, r.line, r.facts, r.problems, r.state, r.offer_id",
    (me) => sql`r.import_id in (select id from listing_import where account_id = ${me})`,
  ),
  liveVideoCheck: give(
    "videoChecks",
    "r.id, r.offer_id, r.scheduled_at, r.completed_at, r.cancelled_at, r.result, r.note, r.checklist, r.position",
    ofMyOffer,
  ),
  locality: NOTHING,
  localityPrice: NOTHING,
  localityReview: give(
    "placeReviews",
    `r.locality_id, r.water, r.power, r.noise, r.roads, r.safety, r.transport, r.body, r.lives, r.from_year, r.to_year,
     r.known_by, r.state, r.hidden_reason, r.created_at`,
    own("author_id"),
  ),
  feedback: give("feedback", "r.rating, r.body, r.page, r.created_at", account),
  feeLine: give(
    "listingOrderLines",
    "r.order_id, r.place_id, r.days, r.sponsored, r.only_extra, r.total_paise, r.refunded_at",
    (me) => sql`r.order_id in (select id from fee_order where account_id = ${me})`,
  ),
  feeOrder: give(
    "listingOrders",
    "r.id, r.tax_percent, r.total_paise, r.created_at, r.cancelled_at, r.begun_at",
    account,
  ),
  feePlace: give(
    "listingPlaces",
    "r.id, r.offer_id, r.sponsored, r.sponsored_until, r.days_waiting, r.started_at, r.paid_until, r.stopped_at, r.ended_at, r.created_at",
    account,
  ),
  feePrice: NOTHING,
  suggestedPick: STAFF,
  matchDecision: FRAUD,
  media: give(
    "media",
    "r.id, r.offer_id, r.kind, r.label, r.state, r.variants, r.hosted_url, r.private_details, r.created_at",
    // What a secret order set aside looks like the person's own removal.
    (me) => sql`(${ofMyOffer(me)} or r.added_by = ${me}) and r.rejected_reason is distinct from 'kept_aside'`,
  ),
  message: give(
    "messages",
    "r.conversation_id, r.sequence, r.kind, r.body, r.details, r.sent_at",
    (me) => sql`r.conversation_id in ${myChats(me)}`,
    { mine: "sender_id" },
  ),
  nominee: give("nominee", "r.name, r.relation, r.contact_encrypted, r.updated_at", account),
  notification: give(
    "notifications",
    "r.topic, r.channel, r.template, r.data, r.created_at, r.sent_at, r.read_at, r.result",
    account,
  ),
  notificationChoice: give("noticeChoices", "r.topic, r.channel, r.enabled", account),
  offer: give(
    "offers",
    `r.id, r.property_id, r.intent, r.seller_role, r.status, r.closed_reason, r.description, r.price_paise,
     r.deposit_paise, r.maintenance_paise, r.brokerage_paise, r.available_from, r.notice_period_days, r.lock_in_months, r.yearly_increase_percent,
     r.public_place_agreed_at, r.published_at, r.created_at, r.updated_at, r.claim, r.waiting_description, r.tribal_land,
     r.ownership, r.ownership_at`,
    own("seller_id"),
  ),
  offerCheck: give("offerChecks", "r.offer_id, r.kind, r.result, r.reason, r.decided_at, r.expires_at", ofMyOffer),
  offerDay: give("offerCounts", "r.offer_id, r.day, r.views, r.contacts, r.saves, r.visits, r.tops", ofMyOffer),
  offerEvent: give("offerHistory", "r.offer_id, r.from_status, r.to_status, r.recorded_at", ofMyOffer),
  offerPaper: give(
    "offerPapers",
    "r.offer_id, r.kind, r.document_id, r.result, r.note, r.created_at, r.decided_at, r.revoked_at, r.revoke_reason",
    ofMyOffer,
  ),
  offerView: left(
    "Coded marks for counting views once. They are deleted after two days.",
    "व्यू एक बार गिनने के कोड वाले निशान। ये दो दिन बाद मिट जाते हैं।",
  ),
  organisation: give(
    "offices",
    "r.id, r.name, r.kind, r.created_at, r.closed_at",
    (me) => sql`r.id in (select organisation_id from organisation_member where account_id = ${me})`,
  ),
  organisationInvite: left(
    "Invitations to an office. They hold only a coded contact.",
    "दफ़्तर के न्योते। इनमें केवल कोड में बदला संपर्क है।",
  ),
  organisationMember: give(
    "officeMemberships",
    "r.organisation_id, r.role, r.may_list, r.may_chat, r.may_numbers, r.joined_at, r.left_at",
    account,
  ),
  organisationSignIn: PROGRAMS,
  partnerAddress: PROGRAMS,
  partnerEvent: PROGRAMS,
  partnerKey: PROGRAMS,
  passkey: give("passkeys", "r.name, r.created_at, r.last_used_at", account),
  passkeyChallenge: SHORT,
  payment: give("payments", "r.id, r.amount_paise, r.status, r.invoice_number, r.created_at, r.paid_at", account),
  paymentDifference: STAFF,
  paymentNotice: left(
    "Raw messages of the payment provider. Your payments and refunds are given.",
    "भुगतान कंपनी के मूल संदेश। आपके भुगतान और रिफ़ंड दिए गए हैं।",
  ),
  phoneCall: give(
    "phoneCalls",
    "r.call_id, r.state, r.number_ends_at, r.seconds, r.created_at",
    (me) => sql`r.call_id in (select id from call_record where conversation_id in ${myChats(me)})`,
  ),
  place: NOTHING,
  placeImport: NOTHING,
  priceHistory: give("priceHistory", "r.offer_id, r.price_paise, r.recorded_at", ofMyOffer),
  productSetting: NOTHING,
  professional: left(
    "Our list of lawyers and surveyors. The ones you asked are named under referrals.",
    "वकीलों और सर्वेक्षकों की हमारी सूची। आपने जिनसे पूछा उनके नाम अनुरोधों में हैं।",
  ),
  projectProgress: give(
    "projectProgress",
    "r.offer_id, r.stage, r.percent, r.note, r.happened_on, r.created_at",
    ofMyOffer,
  ),
  projectRegistration: give("projectRegistrations", "r.offer_id, r.number, r.covers, r.ends_on", ofMyOffer),
  pgRoom: give("pgRooms", "r.offer_id, r.sharing, r.price_paise, r.deposit_paise, r.free_beds", ofMyOffer),
  projectUnitType: give(
    "unitTypes",
    `r.offer_id, r.name, r.bedrooms, r.carpet_sqft, r.built_up_sqft, r.price_paise, r.price_on, r.units_total,
     r.units_left, r.left_on`,
    ofMyOffer,
  ),
  property: give(
    "properties",
    "r.id, r.type, r.typed_address, r.pin_code, r.latitude, r.longitude, r.area_sqft, r.bedrooms, r.project_name",
    (me) => sql`r.id in (select property_id from offer where seller_id = ${me})`,
  ),
  propertyChange: give("propertyChanges", "r.property_id, r.before, r.after, r.recorded_at", own("changed_by")),
  propertyCorrection: give(
    "propertyCorrections",
    "r.property_id, r.proposed, r.reason, r.result, r.note, r.created_at, r.decided_at",
    own("requested_by"),
  ),
  propertyIdentity: FRAUD,
  propertyMerge: STAFF,
  propertyViewer: left(
    "Coded marks for counting each account once for a property. They do not say which account it was.",
    "हर खाते को एक संपत्ति के लिए एक ही बार गिनने के कोड वाले निशान। इनसे पता नहीं चलता कि खाता किसका था।",
  ),
  propertySubmission: give("propertyFacts", "r.property_id, r.offer_id, r.facts, r.created_at", account),
  pushSubscription: give("browserNotices", "r.endpoint, r.created_at", account),
  queueClaim: STAFF,
  rateLimit: SHORT,
  recording: give(
    "recordings",
    "r.call_id, r.buyer_agreed_at, r.seller_agreed_at, r.started_at, r.stopped_at, r.delete_after",
    (me) => sql`r.call_id in (select id from call_record where conversation_id in ${myChats(me)})`,
  ),
  referral: give(
    "referrals",
    `r.professional_id, (select p.name from professional p where p.id = r.professional_id) as professional,
     r.property_id, r.status, r.facts, r.consent_at, r.sent_at, r.answered_at, r.payment_disclosed, r.created_at`,
    account,
  ),
  refund: give(
    "refunds",
    "r.payment_id, r.amount_paise, r.reason, r.status, r.created_at",
    (me) => sql`r.payment_id in (select id from payment where account_id = ${me})`,
  ),
  searchMiss: NOTHING,
  cityAround: NOTHING,
  registeredPrice: NOTHING,
  registerLook: NOTHING,
  reportFigure: NOTHING,
  requestKey: SHORT,
  review: give(
    "reviews",
    "r.id, r.rating, r.reply, r.created_at, r.hidden_at, r.hidden_reason",
    either("author_id", "subject_id"),
    { mine: "author_id" },
  ),
  deal: give(
    "deals",
    "r.id, r.offer_id, r.reason, r.seller_said, r.buyer_said, r.by_paper, r.confirmed_at, r.counts, r.created_at",
    either("seller_id", "buyer_id"),
    { mine: "seller_id", mineAs: "sold" },
  ),
  saleReport: give(
    "saleReports",
    "r.offer_id, r.reason, r.answer, r.answer_by, r.answered_at, r.created_at",
    either("reported_by", "owner_id"),
  ),
  savedProperty: give("savedProperties", "r.property_id, r.saved_at", account),
  savedSearch: give("savedSearches", "r.id, r.name, r.filters, r.frequency, r.consent_at, r.created_at", account),
  schemaMigration: NOTHING,
  searchChange: NOTHING,
  searchRow: left(
    "A prepared copy of public offers for the search. Your offers are given.",
    "खोज के लिए सार्वजनिक प्रस्तावों की तैयार प्रति। आपके प्रस्ताव दिए गए हैं।",
  ),
  securityEvent: give("securityEvents", "r.kind, r.address, r.device, r.recorded_at", account, { job: true }),
  sellerAnswer: give("answerTimes", "r.first_messages, r.answered, r.middle_minutes, r.counted_at", account),
  session: give("sessions", "r.device, r.created_at, r.expires_at, r.revoked_at", account),
  signInCode: SHORT,
  siteVisit: give(
    "siteVisits",
    "r.id, r.offer_id, r.scheduled_at, r.visited_at, r.cancelled_at, r.result, r.note, r.findings, r.latitude, r.longitude",
    ofMyOffer,
  ),
  staffAccess: STAFF,
  staffApproval: STAFF,
  stateInterest: give("stateInterest", "r.state_code, r.created_at", account),
  stateRuleProposal: NOTHING,
  stateRuleSet: NOTHING,
  systemRun: NOTHING,
  taxInvoice: give(
    "invoices",
    `r.number, r.kind, r.issued_at, r.buyer_name, r.place_of_supply, r.tax_percent, r.net_paise, r.central_paise,
     r.state_paise, r.joint_paise, r.total_paise`,
    (me) => sql`r.payment_id in (select id from payment where account_id = ${me})`,
  ),
  travelTime: NOTHING,
  trustReport: NOTHING,
  verification: give(
    "checks",
    "r.kind, r.reference, r.result, r.note, r.checked_at, r.expires_at, r.revoked_at, r.revoke_reason, r.created_at",
    account,
  ),
  visit: give(
    "visits",
    "r.id, r.conversation_id, r.starts_at, r.status, r.seller_said, r.buyer_said, r.created_at",
    (me) => sql`r.conversation_id in ${myChats(me)}`,
    { mine: "proposed_by" },
  ),
  visitShare: give("sharedVisits", "r.visit_id, r.expires_at", account),
};

const FILES_ELSEWHERE: Words = {
  en: "Photos, videos and recordings are listed, but the files are not inside. Open them from your offers and chats.",
  hi: "फ़ोटो, वीडियो और रिकॉर्डिंग की सूची दी गई है, पर फ़ाइलें अंदर नहीं हैं। उन्हें अपने प्रस्तावों और बातचीत से खोलें।",
};
const OTHERS: Words = {
  en: "Reports that other people made, and the names and contacts of other people, are not given.",
  hi: "दूसरों की की हुई शिकायतें, और दूसरे लोगों के नाम और संपर्क नहीं दिए गए हैं।",
};
const FULL_ONLY: Words = {
  en: "Sign-in records, safety notices and the files of your papers are in the full copy. Ask for it in your settings.",
  hi: "साइन-इन का रिकॉर्ड, सुरक्षा सूचनाएँ और आपके कागज़ों की फ़ाइलें पूरी प्रति में हैं। इसे अपनी सेटिंग से माँगें।",
};
const TOO_LARGE: Words = {
  en: "Some papers are too large to put inside. Open them under your papers.",
  hi: "कुछ कागज़ इतने बड़े हैं कि अंदर नहीं रखे जा सकते। उन्हें अपने कागज़ों में खोलें।",
};
const UNREADABLE: Words = {
  en: "Some papers could not be read and are not inside. Ask support about them.",
  hi: "कुछ कागज़ पढ़े नहीं जा सके और अंदर नहीं हैं। उनके बारे में सहायता से पूछें।",
};

const leftOut = (full: boolean): Words[] => [
  ...new Set(Object.values(DOWNLOAD).flatMap((part) => ("left" in part ? [part.left] : []))),
  FILES_ELSEWHERE,
  OTHERS,
  ...(full ? [] : [FULL_ONLY]),
];

async function accountPart(trx: Trx, me: string, full: boolean) {
  const row = await trx
    .selectFrom("account")
    .where("id", "=", me)
    .select([
      "id",
      "displayName as name",
      "language",
      "noticeLanguage",
      (own) =>
        own
          .selectFrom("locality")
          .whereRef("locality.id", "=", "account.homeDistrictId")
          .select("locality.nameEn")
          .as("homeDistrict"),
      "createdAt",
      "adultConfirmedAt",
      "quietFrom",
      "quietTo",
      "deleteAfter",
      "restrictedReason",
      "restrictedUntil",
    ])
    .executeTakeFirstOrThrow();
  let phone: Buffer | null;
  let email: Buffer | null;
  // The API cannot read the columns, only ask for its own. The job has no "own".
  if (full) {
    const found = await trx
      .selectFrom("account")
      .where("id", "=", me)
      .select(["phoneEncrypted", "emailEncrypted"])
      .executeTakeFirstOrThrow();
    ({ phoneEncrypted: phone, emailEncrypted: email } = found);
  } else {
    const { rows } = await sql<{ phone: Buffer | null; email: Buffer | null }>`select * from own_contact()`.execute(
      trx,
    );
    ({ phone, email } = rows[0]!);
  }
  const { quietFrom, quietTo, ...rest } = row;
  return {
    ...rest,
    phone: phone && decrypt(phone),
    email: email && decrypt(email),
    quietHours: [quietFrom, quietTo],
  };
}

const opened = (row: Record<string, unknown>) => {
  const { newEncrypted, contactEncrypted, storageKey, ...rest } = row;
  const contact = (newEncrypted ?? contactEncrypted) as Buffer | undefined;
  return { ...rest, ...(contact && { contact: decrypt(contact) }), ...(storageKey !== undefined && { storageKey }) };
};

/** `full` is the background job. Without it the transaction must be the person's own. */
export async function collect(trx: Trx, me: string, full: boolean) {
  const copy: Record<string, unknown> = { account: await accountPart(trx, me, full) };
  for (const [key, part] of Object.entries(DOWNLOAD)) {
    if (!("columns" in part) || (part.job && !full)) continue;
    const mine = part.mine ? sql`, (r.${sql.raw(part.mine)} = ${me}) as ${sql.raw(part.mineAs ?? "mine")}` : sql``;
    // A review that staff hid is shown again only to its author.
    const body =
      key === "review" ? sql`, case when r.hidden_at is null or r.author_id = ${me} then r.body end as body` : sql``;
    const { rows } = await sql<Record<string, unknown>>`
      select ${sql.raw(part.columns)}${mine}${body} from ${sql.table(tableName(key))} r
      where ${part.where(me)} order by 1, 2`.execute(trx);
    copy[part.as] = key === "nominee" ? (rows[0] ? opened(rows[0]) : null) : rows.map(opened);
  }
  return { ...copy, leftOut: leftOut(full) };
}

type Paper = { id: string; state: string; storageKey?: string; file?: string };

/** The most that all papers together may weigh inside one copy. */
const PAPER_BYTES = 50 * 1024 * 1024;

/** What the encryption adds to a file, and more. */
const SEAL_BYTES = 1024;

/** The paper, or what keeps it out. A store that does not answer still stops the copy, which is then tried again. */
async function readPaper(key: string, room: number): Promise<Buffer | Words> {
  let sealed: Buffer;
  try {
    if ((await size(key)) > room + SEAL_BYTES) return TOO_LARGE;
    sealed = await load(key);
  } catch (error) {
    if (!isMissing(error)) throw error;
    console.error("paper missing in a data copy", key);
    return UNREADABLE;
  }
  try {
    const data = decryptFile(sealed);
    return data.length > room ? TOO_LARGE : data;
  } catch (error) {
    // A key that is not listed any more looks like this too, for every paper.
    console.error("paper unreadable in a data copy", key, error);
    return UNREADABLE;
  }
}

/** Puts the papers inside and answers with what had to stay out. */
async function addPapers(papers: Paper[]): Promise<Set<Words>> {
  let room = PAPER_BYTES;
  const out = new Set<Words>();
  for (const paper of papers) {
    const key = paper.storageKey;
    delete paper.storageKey;
    if (!key || paper.state !== "ready") continue;
    const data = await readPaper(key, room);
    if (Buffer.isBuffer(data)) {
      room -= data.length;
      paper.file = data.toString("base64");
    } else out.add(data);
  }
  return out;
}

export const COPY_DAYS = 7;

async function make(db: Db, id: string, accountId: string): Promise<void> {
  const copy = await asAccount(db, null, (trx) => collect(trx, accountId, true));
  copy.leftOut.push(...(await addPapers((copy as unknown as { papers: Paper[] }).papers)));
  const key = `private/exports/${id}`;
  await save(key, encryptFile(Buffer.from(JSON.stringify(copy, null, 2))));
  const given = await db.transaction().execute(async (trx) => {
    const open = await trx
      .updateTable("dataRequest")
      .set({
        fileKey: key,
        fileReadyAt: now,
        fileEndsAt: sql<Date>`now() + make_interval(days => ${COPY_DAYS})`,
        leftOut: JSON.stringify(copy.leftOut),
        completedAt: now,
      })
      .where("id", "=", id)
      .where("completedAt", "is", null)
      .returning("id")
      .executeTakeFirst();
    if (open) await notify(trx, accountId, "security", "download_ready", `copy:${id}`, {});
    return open;
  });
  // The account ended while its copy was made.
  if (!given) await remove(key);
}

/** Makes the copies that were asked for and removes those whose time is over. */
export async function makeCopies(db: Db): Promise<void> {
  const old = await db
    .selectFrom("dataRequest")
    .where("fileEndsAt", "<", now)
    .where("fileKey", "is not", null)
    .select(["id", "fileKey"])
    .execute();
  for (const { id, fileKey } of old) {
    await remove(fileKey!);
    await db.updateTable("dataRequest").set({ fileKey: null }).where("id", "=", id).execute();
  }
  const asked = await db
    .selectFrom("dataRequest")
    .where("kind", "=", "download")
    .where("completedAt", "is", null)
    .orderBy("createdAt")
    .select(["id", "accountId"])
    .limit(20)
    .execute();
  const failures: unknown[] = [];
  for (const row of asked) await make(db, row.id, row.accountId).catch((error) => failures.push(error));
  if (failures.length) throw new AggregateError(failures, `${failures.length} copies failed`);
}
