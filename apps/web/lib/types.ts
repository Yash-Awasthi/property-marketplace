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
  photo: Variant[] | null;
  /** The first five photos of all sellers, for the collage. */
  photos?: Variant[][];
  photoCount?: number;
}

export interface ProjectCard extends Card {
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
  saleLow: number | null;
  saleHigh: number | null;
  rentLow: number | null;
  rentHigh: number | null;
  details: Record<string, unknown>;
}

export interface SearchReply {
  items: Card[];
  total: number;
  more: boolean;
  next: number | null;
  advert: { propertyId: string; pricePaise: number; typedAddress: string } | null;
  relax: { filter: string; results: number } | null;
}

export interface MediaItem {
  id: string;
  offerId: string;
  kind: "photo" | "video" | "photo_360" | "video_360" | "model_3d" | "floor_plan" | "hosted_tour";
  variants: Variant[];
  publicKey: string | null;
  hostedUrl: string | null;
  altered: boolean;
  label: string | null;
  hotspots: { to: string; yaw: number; pitch: number }[];
  position: number;
}

export interface Seller {
  offerId: string;
  sellerId: string;
  name: string;
  role: string;
  intent: Intent;
  pricePaise: number;
  depositPaise: number | null;
  maintenancePaise: number | null;
  brokeragePaise: number | null;
  availableFrom: string | null;
  noticePeriodDays: number | null;
  description: string;
  updatedAt: string;
  availabilityConfirmedAt: string;
  checks: { kind: string; provider: string; checkedAt: string; expiresAt: string | null }[];
  authority: { kind: string; checkedAt: string }[];
  liveVideoAt: string | null;
  siteVisit: { visitedAt: string; staff: string } | null;
  reviews: { average: number | null; count: number };
  papers: { kind: string; result: string }[];
}

type Both = { en: string[]; hi: string[] };

export interface Property {
  movedTo?: string;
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
  available: boolean;
  frozen: boolean;
  saved: boolean;
  sellers: Seller[];
  media: MediaItem[];
  rules: {
    stampDutyPercent: { standard: number; women: number } | null;
    registrationPercent: number | null;
    reminders: { sale: Both; rent: Both; land: Both };
    papers: { kind: string; en: string; hi: string }[];
    farmlandBuyers: { en: string; hi: string } | null;
    effectiveFrom: string;
  } | null;
}

export interface Me {
  id: string;
  name: string;
  language: string;
  roles: string[];
  checks: { kind: string; result: string; checkedAt: string | null; expiresAt: string | null }[];
  quietFrom: number;
  quietTo: number;
}

export interface Locality {
  id: string;
  nameEn: string;
  nameHi: string | null;
  district: string;
  stateCode: string;
  latitude: number;
  longitude: number;
}

export interface OwnOffer {
  id: string;
  propertyId: string;
  intent: Intent;
  sellerRole: string;
  status: string;
  version: number;
  type: string;
  typedAddress: string;
  areaSqft: number;
  propertyStatus: string;
  pricePaise: number | null;
  depositPaise: number | null;
  maintenancePaise: number | null;
  brokeragePaise: number | null;
  availableFrom: string | null;
  noticePeriodDays: number | null;
  description: string;
  tribalLand: string | null;
  closedReason: string | null;
  availabilityConfirmedAt: string | null;
  checks: { kind: string; result: string; reason: string | null }[];
  media: (MediaItem & { state: string; bytes: number; uploadedBytes: number; rejectedReason: string | null })[];
  authority: { id: string; kind: string; result: string; note: string | null; revokedAt: string | null }[];
  checklist: { kind: string; en: string; hi: string; result: string | null; note: string | null }[];
  latitude: number;
  longitude: number;
  pinCode: string;
  stateCode: string;
  missing: string[];
  last30Days: { views: number; contacts: number };
}

export interface Conversation {
  id: string;
  offerId: string;
  propertyId: string;
  buyerId: string;
  sellerId: string;
  buyerName: string;
  sellerName: string;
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
  kind: string;
  body: string;
  warning: string | null;
  details: { documentId?: string };
  sentAt: string;
}
