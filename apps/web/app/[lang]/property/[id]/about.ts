import { askedPrice, sizeOf } from "@/lib/format";
import type { About } from "@/lib/page-data";
import { districtName, propertyPath } from "@/lib/paths";
import type { Language } from "@/lib/site";
import { pick, typeName } from "@/lib/text";
import type { PageData } from "./shown";
import { isClosed, placeOf, titleOf } from "./view";

/** Only facts of the page, never the typed address or a seller's name. */
function described(property: PageData, lang: Language) {
  const t = pick(lang);
  const place = placeOf(property, lang);
  const size = sizeOf(property, lang);
  const prices = property.sellers.flatMap((seller) => (seller.intent === "sale" ? (seller.pricePaise ?? []) : []));
  const price = !isClosed(property) && prices.length;
  const asked = price ? askedPrice(property.type, Math.min(...prices), Math.max(...prices), lang) : "";
  return `${typeName(lang, property.type)}, ${place}, ${districtName(lang, property)}. ${size}.${
    asked && t(` ${asked} for sale.`, ` बिक्री के लिए ${asked}।`)
  }`;
}

export const about = (property: PageData, lang: Language): About => ({
  lang,
  // A project has one address for search engines: that of its project page, when it has one.
  path: property.project?.id === property.id ? `/projects/${property.id}` : (to) => propertyPath(to, property),
  title: titleOf(property, lang),
  description: described(property, lang),
  index: !isClosed(property) && property.details.demonstration !== true,
  picture: { property: property.id },
});
