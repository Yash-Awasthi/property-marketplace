import type { Property, Seller } from "@/lib/types";

/** A seller as the public page or the seller's preview gives it. The preview leaves some facts out. */
export type ShownSeller = Omit<
  Seller,
  "pricePaise" | "availabilityConfirmedAt" | "checks" | "authority" | "liveVideoAt" | "siteVisit" | "reviews"
> & {
  pricePaise: number | null;
  availabilityConfirmedAt: string | null;
  checks: { kind: string; provider: string; checkedAt: string | null; expiresAt: string | null }[];
  authority: { kind: string; checkedAt?: string | null }[];
  liveVideoAt?: string | null;
  siteVisit?: { visitedAt: string } | null;
  reviews?: { average: number | null; count: number };
};

/** The answer of GET /properties/:id, or of the preview of an offer. */
export type PageData = Omit<Property, "sellers"> & {
  sellers: ShownSeller[];
  page?: "public" | "closed";
  /** False: latitude and longitude are the middle of the locality. */
  exactPlace?: boolean;
  preview?: boolean;
  /** The public project page of this property, or of the project it is in. */
  project?: { id: string; name: string } | null;
};
