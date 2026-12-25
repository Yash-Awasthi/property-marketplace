import { z } from "zod";
import { switches } from "./settings.ts";
import { supplierSlot } from "./supplier.ts";

export const limits = {
  /** A record dated longer ago than this goes to a reviewer. */
  oldDays: 365,
  /** Areas nearer than this count as the same. */
  areaPercent: 5,
};

export interface LandRecordSupplier {
  name: string;
  find(
    ask: { stateCode: string; villageCode: string; by: "khasra" | "ulpin"; number: string },
    signal: AbortSignal,
  ): Promise<unknown>;
}

/** Only these fields are read. Names of owners and anything else a supplier sends are dropped here. */
export const foundShape = z.object({
  records: z
    .array(
      z.object({
        source: z.string().trim().min(3).max(100),
        certified: z.boolean(),
        recordedOn: z.iso.date().nullable(),
        khasra: z
          .string()
          .regex(/^\d[\d\p{L}\p{M}/.-]{0,19}$/u)
          .nullish(),
        ulpin: z
          .string()
          .regex(/^[A-Z0-9]{14}$/)
          .nullish(),
        areaSqft: z.number().positive().max(1e10).nullish(),
        landUse: z.enum(["residential", "commercial", "industrial", "agricultural"]).nullish(),
      }),
    )
    .max(10),
});
export type FoundRecord = z.infer<typeof foundShape>["records"][number];

export const landSupplier = supplierSlot<LandRecordSupplier>({
  label: "land record supplier",
  variable: "LAND_RECORD_SUPPLIER",
  on: () => switches.landRecords,
  standIn: () => ({ name: "stand-in", find: async () => ({ records: [] }) }),
});

export interface Listing {
  land: boolean;
  farmland: boolean;
  areaSqft: number;
  partOfKhasra: boolean;
  landUse: string | null;
}

export type Differences = Partial<{
  area: { record: number; listing: number };
  landUse: { record: string; listing: string };
  records: number;
  old: string;
}>;

/** What a reviewer should look at. Empty when record and listing agree. */
export function differencesOf(found: FoundRecord[], listing: Listing, today = Date.now()): Differences {
  const differs: Differences = {};
  const [record] = found;
  if (found.length > 1) return { records: found.length };
  if (!record) return differs;
  if (record.recordedOn && today - Date.parse(record.recordedOn) > limits.oldDays * 86_400_000) {
    differs.old = record.recordedOn;
  }
  if (!listing.land) return differs;
  if (record.areaSqft) {
    const gap = listing.areaSqft - record.areaSqft;
    // A part of a khasra may be smaller than the whole, never larger.
    const off = listing.partOfKhasra ? gap : Math.abs(gap);
    if (off > (record.areaSqft * limits.areaPercent) / 100) {
      differs.area = { record: record.areaSqft, listing: listing.areaSqft };
    }
  }
  const said = listing.landUse ?? (listing.farmland ? "agricultural" : null);
  if (record.landUse && said && record.landUse !== said) differs.landUse = { record: record.landUse, listing: said };
  return differs;
}

const OWNER = /owner|holder|khatedar|swami|स्वामी|मालिक|खातेदार/i;

/** Staff are told to leave owners out when they type a record. This is for when one slips in. */
export const withoutOwners = (record: unknown) =>
  Object.fromEntries(Object.entries(record as Record<string, string>).filter(([name]) => !OWNER.test(name)));
