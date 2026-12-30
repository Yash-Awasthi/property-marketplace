/** Readable addresses with the id at the end. Only the kind and the locality go into the words, never the address. */
import { sizeOf } from "./format";
import { typeName } from "./names";
import type { Language } from "./site";

export const PLACE_KINDS = {
  home: { one: "house", many: "houses", en: "Houses", hi: "मकान" },
  flat: { one: "flat", many: "flats", en: "Flats", hi: "फ़्लैट" },
  building: { one: "building", many: "buildings", en: "Whole buildings", hi: "पूरी इमारतें" },
  commercial_unit: { one: "shop-or-office", many: "shops-and-offices", en: "Shops and offices", hi: "दुकान और दफ़्तर" },
  plot: { one: "plot", many: "plots", en: "Plots", hi: "प्लॉट" },
  farmland: { one: "farmland", many: "farmland", en: "Farmland", hi: "खेती की ज़मीन" },
  project: { one: "project", many: "projects", en: "Projects", hi: "प्रोजेक्ट" },
  pg: { one: "pg", many: "pg-and-hostels", en: "PG and hostels", hi: "पीजी और हॉस्टल" },
} as const;

export type Kind = keyof typeof PLACE_KINDS;
export type Intent = "sale" | "rent";

export interface Named {
  id: string;
  nameEn: string;
  district?: string;
}

const words = (parts: (string | undefined)[]) =>
  [...new Set(parts.filter(Boolean).map((part) => part!.toLowerCase()))]
    .join(" ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const withId = (text: string, id: string) => (text ? `${text}-${id}` : id);

export const idAtEnd = (value: string) =>
  /(?:^|-)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(value)?.[1]?.toLowerCase();

export const propertyPath = (lang: Language, property: Named & { type: string }) =>
  `/${lang}/property/${withId(
    words([PLACE_KINDS[property.type as Kind]?.one, property.nameEn, property.district]),
    property.id,
  )}`;

export const placePath = (lang: Language, type: Kind, intent: Intent, place: Named) =>
  `/${lang}/in/${PLACE_KINDS[type].many}-for-${intent}/${withId(words([place.nameEn, place.district]), place.id)}`;

/** The type and intent that the first part of a place address names. */
export function placeKind(part: string): { type: Kind; intent: Intent } | undefined {
  const [, many, intent] = /^(.+)-for-(sale|rent)$/.exec(part) ?? [];
  const type = (Object.keys(PLACE_KINDS) as Kind[]).find((key) => PLACE_KINDS[key].many === many);
  return type && { type, intent: intent as Intent };
}

interface Place {
  nameEn: string;
  nameHi: string | null;
  district: string;
  districtHi?: string | null;
}

export const districtName = (lang: Language, place: Pick<Place, "district" | "districtHi">) =>
  (lang === "hi" && place.districtHi) || place.district;

/** "Shankar Nagar, Raipur", and a city named like its district only once. */
export const placeName = (lang: Language, place: Place & { cityEn?: string; cityHi?: string | null }) => {
  const name = (lang === "hi" && place.nameHi) || place.nameEn;
  if (place.cityEn) return `${name}, ${(lang === "hi" && place.cityHi) || place.cityEn}`;
  return place.district === place.nameEn ? name : `${name}, ${districtName(lang, place)}`;
};

/** "Flats for sale" */
export const kindFor = (lang: Language, type: Kind, intent: Intent) =>
  lang === "hi"
    ? `${intent === "sale" ? "बिक्री" : "किराए"} के लिए ${PLACE_KINDS[type].hi}`
    : `${PLACE_KINDS[type].en} for ${intent}`;

export const placeHeading = (
  lang: Language,
  type: Kind,
  intent: Intent,
  place: Parameters<typeof placeName>[1],
): string =>
  lang === "hi"
    ? `${placeName(lang, place)} में ${intent === "sale" ? "बिक्री" : "किराए"} के लिए ${PLACE_KINDS[type].hi}`
    : `${PLACE_KINDS[type].en} for ${intent} in ${placeName(lang, place)}`;

/**
 * The name of one property, for titles, headings, cards and the share picture: "2 BHK flat for sale in Shankar
 * Nagar, Raipur". Land is named by its size. The price is not part of it, because it changes.
 */
export function homeName(
  lang: Language,
  home: { type: string; bedrooms?: number | null | undefined; areaSqft: number },
  place: string,
  intents: Intent[] = [],
) {
  const kind = typeName(lang, home.type);
  const small = home.type === "pg" ? kind : kind.toLowerCase();
  const what =
    home.type === "plot" || home.type === "farmland"
      ? `${sizeOf(home, lang)} ${small}`
      : home.bedrooms
        ? `${home.bedrooms} BHK ${small}`
        : home.bedrooms === 0 && home.type === "flat"
          ? lang === "hi"
            ? "स्टूडियो फ़्लैट"
            : "Studio flat"
          : kind;
  const sale = intents.includes("sale");
  const rent = intents.includes("rent");
  if (lang === "hi") {
    const offered = sale && rent ? "बिक्री और किराए के लिए " : sale ? "बिक्री के लिए " : rent ? "किराए के लिए " : "";
    return `${place} में ${offered}${what}`;
  }
  const offered = sale && rent ? " for sale and rent" : sale ? " for sale" : rent ? " for rent" : "";
  return `${what}${offered} in ${place}`;
}
