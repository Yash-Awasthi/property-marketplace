import { pick } from "@/lib/text";
import type { SectionProps } from "../[[...path]]/page";

function Soon({ lang }: SectionProps) {
  return <p>{pick(lang)("This is not open yet.", "यह अभी शुरू नहीं हुआ है।")}</p>;
}

export const Bulk = Soon;
export const OneImport = Soon;
