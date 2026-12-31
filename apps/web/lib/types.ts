/** Shapes of the replies the pages use. Times arrive as text. */
export type Intent = "sale" | "rent";
export interface Variant {
  width: number;
  height: number;
  url: string;
}

export interface Card {
  id: string;
  type: string;
  typedAddress: string;
  latitude: number;
  longitude: number;
  areaSqft: number;
  bedrooms: number | null;
  nameEn: string;
  nameHi: string | null;
  low: number;
  high: number;
  sellers: number;
  confirmed: string;
  frozen: boolean;
  /** Accounts that opened it, each counted once. */
  views: number;
  photo: Variant[] | null;
  /** The first five photos of all sellers, for the collage. */
  photos?: Variant[][];
  photoCount?: number;
}

export interface ProjectCard extends Card {
  projectName?: string | null;
  reraNumber: string | null;
  readyBy: string | null;
  totalUnits: number | null;
  builder: { id: string; name: string } | null;
}

export interface HomeReply {
  recent: Card[];
  rentals: Card[];
  projects: ProjectCard[];
  commercial: (Card & { rent: boolean })[];
  localities: { id: string; nameEn: string; nameHi: string | null; count: number; low: number | null }[];
  types: { type: string; count: number }[];
}

export interface CompareCard extends Omit<Card, "low" | "high"> {
  /** "closed": no offer is left. Absent from the list a visitor makes, which has no closed ones. */
  page?: "public" | "closed";
  saleLow: number | null;
  saleHigh: number | null;
  rentLow: number | null;
  rentHigh: number | null;
  details: Record<string, unknown>;
}

/** `low`, `high` and `sellers` are of the offers that match; the `all` ones of every offer. */
export interface SearchCard extends Card {
  allLow: number;
  allHigh: number;
  allSellers: number;
  /** False: the latitude and longitude are those of the locality. */
  exactPlace: boolean;
}

export interface SearchReply {
  items: SearchCard[];
  total: number;
  more: boolean;
  /** Nothing is listed past this many. */
  most: number;
  /** The filter to set when there are more. */
  suggest: string | null;
  next: number | null;
  /** Above the results: places that were paid for, and those an administrator picked. */
  top: (SearchCard & { label: "sponsored" | "suggested"; seller: string; sellerRole: string })[];
  relax: { filter: string; results: number } | null;
  /** They lack one of the typed words. Only when nothing has them all. */
  close: SearchCard[];
}

export interface MediaItem {
  id: string;
  offerId: string;
  kind: "photo" | "video" | "photo_360" | "video_360" | "model_3d" | "scan_3d" | "floor_plan" | "hosted_tour";
  variants: Variant[];
  publicKey: string | null;
  hostedUrl: string | null;
  altered: boolean;
  /** Somebody reported it as false, and a reviewer has not decided yet. */
  inDoubt?: boolean;
  label: string | null;
  hotspots: { to: string; yaw: number; pitch: number }[];
  position: number;
}

/** A kind of room in a PG. Prices are for one bed. */
export interface Room {
  sharing: number;
  pricePaise: number;
  depositPaise: number;
  freeBeds: number;
}

export interface Seller {
  offerId: string;
  sellerId: string;
  name: string;
  /** Three confirmed deals and no false listing since. */
  verified?: boolean;
  deals?: number;
  /** An owner whose title we checked. They come first. */
  proven?: boolean;
  /** Its name, once the registration of the office was checked. */
  office?: string | null;
  role: string;
  intent: Intent;
  pricePaise: number;
  rooms?: Room[] | null | undefined;
  depositPaise: number | null;
  maintenancePaise: number | null;
  brokeragePaise: number | null;
  availableFrom: string | null;
  noticePeriodDays: number | null;
  lockInMonths: number | null;
  yearlyIncreasePercent: number | null;
  description: string;
  ownership?: Ownership | null;
  ownershipAt?: string | null;
  updatedAt: string;
  availabilityConfirmedAt: string;
  checks: { kind: string; provider: string; checkedAt: string; expiresAt: string | null }[];
  authority: { kind: string; checkedAt: string }[];
  liveVideoAt: string | null;
  siteVisit: { visitedAt: string; staff: string } | null;
  reviews: { average: number | null; count: number };
  papers: { kind: string; result: string }[];
  /** Only while it is good. */
  answerMinutes?: number | null;
}

type Both = { en: string[]; hi: string[] };

type Answer = "no" | "yes" | "unknown";
/** What the seller says about a property for sale. */
export type Ownership = Record<"allAgree" | "ownerDied" | "loan" | "courtCase", Answer>;

export interface Property {
  movedTo?: string;
  /** When the first of its offers was published. */
  postedAt?: string | null;
  id: string;
  type: string;
  typedAddress: string;
  pinCode: string;
  latitude: number;
  longitude: number;
  locationFrom: string;
  areaSqft: number;
  bedrooms: number | null;
  details: Record<string, unknown>;
  boundaryGeojson: { coordinates: [number, number][][] } | null;
  identity: Record<"khasra" | "plot" | "building" | "tower" | "ulpin" | "reraNumber", string | undefined>;
  stateCode: string;
  localityId: string;
  nameEn: string;
  nameHi: string | null;
  district: string;
  districtHi?: string | null;
  available: boolean;
  frozen: boolean;
  saved: boolean;
  views: number;
  sellers: Seller[];
  media: MediaItem[];
  rules: {
    stampDutyPercent: { standard: number; women: number } | null;
    registrationPercent: number | null;
    reminders: { sale: Both; rent: Both; land: Both; project?: Both };
    papers: { kind: string; en: string; hi: string }[];
    farmlandBuyers: { en: string; hi: string } | null;
    effectiveFrom: string;
  } | null;
}

/** Waiting, passed until a date, ends soon, or ended. */
export type CheckState = "waiting" | "passed" | "ends_soon" | "ended" | "failed" | "revoked";

export interface Me {
  id: string;
  name: string;
  language: string;
  roles: string[];
  checks: { kind: string; result: string; checkedAt: string | null; expiresAt: string | null; state?: CheckState }[];
  quietFrom: number;
  quietTo: number;
  noticeLanguage?: string;
  /** Whose prices are shown first. */
  homeDistrictId?: string | null;
  status?: "active" | "restricted" | "suspended" | "leaving";
  restriction?: { reason: string; until: string | null } | null;
  /** The privacy notice has changed since this person last agreed to it. */
  noticeNeeded?: boolean;
  /** Set while a deletion can still be stopped. */
  deleteAfter?: string | null;
  contacts?: OwnContact[];
  storage?: { bytes: number; most: number };
}

export interface OwnContact {
  kind: "phone" | "email";
  /** Only the last characters. */
  shown: string;
  change: { id: string; to: string; waitingUntil: string } | null;
}

export interface Locality {
  id: string;
  nameEn: string;
  nameHi: string | null;
  district: string;
  districtHi?: string | null;
  stateCode: string;
  latitude: number;
  longitude: number;
  kind?: "state" | "district" | "city" | "locality";
  /** The city it lies in. */
  cityId?: string;
  cityEn?: string;
  cityHi?: string | null;
  /** Another place close to it, for a name that the city has twice. */
  nearEn?: string | null;
  nearHi?: string | null;
  /** The places that people of this city also mean. */
  around?: { id: string; nameEn: string; nameHi: string | null }[];
}

export interface OwnOffer {
  /** Eight of ten listings were approved within this time lately. Null while there are too few to say. */
  approvalHours?: number | null;
  id: string;
  propertyId: string;
  sellerId: string;
  sellerName: string;
  organisationId?: string | null;
  intent: Intent;
  sellerRole: string;
  /** Proves the property without offering it. */
  claim?: boolean;
  status: string;
  version: number;
  type: string;
  typedAddress: string;
  areaSqft: number;
  propertyStatus: string;
  rooms?: Room[];
  pricePaise: number | null;
  depositPaise: number | null;
  maintenancePaise: number | null;
  brokeragePaise: number | null;
  availableFrom: string | null;
  noticePeriodDays: number | null;
  lockInMonths: number | null;
  yearlyIncreasePercent: number | null;
  description: string;
  /** A new text of a public listing, which a reviewer has not read yet. */
  waitingDescription?: string | null;
  tribalLand: string | null;
  ownership?: Ownership | null;
  closedReason: string | null;
  /** Why staff paused it. It stays when the seller closes the offer meanwhile. */
  staffHold: string | null;
  availabilityConfirmedAt: string | null;
  checks: { kind: string; result: string; reason: string | null }[];
  media: (MediaItem & { state: string; bytes: number; uploadedBytes: number; rejectedReason: string | null })[];
  authority: {
    id: string;
    kind: string;
    result: string;
    note: string | null;
    revokedAt: string | null;
    expiresAt?: string | null;
    /** The prices that the owner agreed to, and one outside them that waits for the owner. */
    priceLowPaise?: number | null;
    priceHighPaise?: number | null;
    askedPricePaise?: number | null;
  }[];
  checklist: { kind: string; en: string; hi: string; result: string | null; note: string | null }[];
  latitude: number;
  longitude: number;
  pinCode: string;
  stateCode: string;
  missing: string[];
  last30Days: { views: number; contacts: number };
}

/** Answers with more than one page end with the place to go on from. */
export interface Page<T> {
  items: T[];
  next: string | null;
}

/** A live check of land by video or by a visit of our staff. */
export interface LiveCheck {
  id: string;
  kind: "video" | "visit";
  proposedTimes: string[];
  scheduledAt: string | null;
  acceptedAt: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  result: string;
  reason: string | null;
  expiresAt: string | null;
}

export interface SaleReport {
  id: string;
  offerId: string;
  reason: "sold" | "let";
  answerBy: string;
  answer: "yes" | "no" | null;
}

export interface Visit {
  id: string;
  startsAt: string;
  status: string;
  proposedBy: string;
  /** What each side said after the visit. Empty until they answer. */
  buyerSaid?: "yes" | "no" | null;
  sellerSaid?: "yes" | "no" | null;
}

export interface Download {
  state: "making" | "ready" | "ended";
  readyAt: string | null;
  endsAt: string | null;
  bytes: number | null;
  leftOut: { what: string; why: string }[];
}

export interface Claim {
  queue: string;
  caseId: string;
  staffId: string;
  staffName: string;
  endsAt: string;
}

/** Everything staff see and can do for one property. */
export interface Workspace {
  property: Property & { status: string };
  offers: (OwnOffer & { sellerId: string; sellerName: string; sellerStatus: string })[];
  media: (MediaItem & { state: string; hiddenUntil: string | null; hiddenReason: string | null })[];
  complaints: { number: number; category: string; createdAt: string; resolveBy: string; outcome: string | null }[];
  corrections: { id: string; proposed: Record<string, unknown>; result: string; createdAt: string }[];
  history: { before: Record<string, unknown>; after: Record<string, unknown>; recordedAt: string }[];
  audit: { action: string; actor: string | null; reason: string | null; recordedAt: string }[];
}

export interface Conversation {
  /** Set when nothing new can be written here. */
  closedAt?: string | null;
  lastMessageAt?: string | null;
  id: string;
  offerId: string;
  propertyId: string;
  buyerId: string;
  sellerId: string;
  buyerName: string;
  sellerName: string;
  /** The office of the seller, once its registration was checked. */
  office?: string | null;
  lastSequence: number;
  buyerReadTo: number;
  sellerReadTo: number;
  buyerAllowsCalls: boolean;
  sellerAllowsCalls: boolean;
  intent: Intent;
  pricePaise: number;
  offerStatus: string;
  propertyStatus: string;
  typedAddress: string;
  blocked: boolean;
  last: { body: string; senderId: string; sentAt: string } | null;
  visits?: { id: string; startsAt: string; status: string; proposedBy: string }[];
  privateUnit?: string | null;
}

export interface Message {
  id: string;
  sequence: number;
  senderId: string;
  senderName: string;
  kind: string;
  body: string;
  warning: string | null;
  details: { documentId?: string };
  sentAt: string;
}
