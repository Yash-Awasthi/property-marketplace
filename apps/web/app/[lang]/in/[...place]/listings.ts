import type { Intent, Kind } from "@/lib/paths";

type Named = { id: string; nameEn: string; nameHi: string | null };

/** The answer of GET /localities/:id/listings. */
export interface Listings {
  place: Named & { district: string; districtHi?: string | null };
  above: Named[];
  count: number;
  low: number | null;
  high: number | null;
  enough: boolean;
  others: { type: Kind; intent: Intent; count: number }[];
  near: (Named & { count: number })[];
  price: { month: string; medianPaisePerSqft: number; recordCount: number } | null;
  landmarks: { kind: string; nameEn: string; nameHi: string | null; km: number }[];
}
