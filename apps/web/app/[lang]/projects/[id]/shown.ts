import type { Language } from "@/lib/site";
import { pick } from "@/lib/text";
import type { Intent, Variant } from "@/lib/types";

export interface UnitType {
  id: string;
  name: string;
  bedrooms: number | null;
  carpetSqft: number;
  builtUpSqft: number | null;
  pricePaise: number | null;
  priceOn: string | null;
  unitsTotal: number | null;
  unitsLeft: number | null;
  leftOn: string | null;
  plan: Variant[] | null;
}

export interface ProgressEntry {
  id: string;
  stage: string;
  percent: number | null;
  note: string | null;
  happenedOn: string;
  photos: { id: string; variants: Variant[] }[];
}

export interface Registration {
  number: string;
  covers: string | null;
  endsOn: string | null;
  ended: boolean;
  checked: boolean;
}

/** The answer of GET /projects/:id. */
export interface Project {
  movedTo?: string;
  id: string;
  name: string;
  typedAddress: string;
  areaSqft: number;
  localityId: string;
  nameEn: string;
  nameHi: string | null;
  district: string;
  districtHi: string | null;
  reraNumber: string | null;
  readyBy: string | null;
  totalUnits: number | null;
  demonstration: boolean;
  builder: { id: string; name: string } | null;
  unitTypes: UnitType[];
  progress: ProgressEntry | null;
  registrations: Registration[];
  flats: {
    id: string;
    type: string;
    bedrooms: number | null;
    areaSqft: number;
    tower: string | null;
    intent: Intent;
    pricePaise: number;
  }[];
}

export const STAGES = ["planned", "foundation", "structure", "finishing", "ready"] as const;

export function stageName(lang: Language, stage: string): string {
  const t = pick(lang);
  const names: Record<string, string> = {
    planned: t("Planned", "योजना में"),
    foundation: t("Foundation", "नींव"),
    structure: t("Structure", "ढाँचा"),
    finishing: t("Finishing", "फ़िनिशिंग"),
    ready: t("Ready", "तैयार"),
  };
  return names[stage] ?? stage;
}
