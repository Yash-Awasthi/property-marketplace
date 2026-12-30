/** The columns of the file, and how a line of it becomes the facts the listing form sends. */
import { readCsv } from "../../place-file.ts";
import { settings } from "../../settings.ts";

type Kind = "text" | "number" | "money" | "yes" | "date" | "boundary" | "names";
interface Column {
  key: string;
  en: string;
  hi: string;
  /** Where the value stands in the request of the listing form. */
  field: string;
  kind: Kind;
}

const column = (key: string, en: string, hi: string, field: string, kind: Kind = "text"): Column => ({
  key,
  en,
  hi,
  field,
  kind,
});
const fact = (key: string, en: string, hi: string, name: string, kind: Kind = "text") =>
  column(key, en, hi, `property.details.${name}`, kind);
const known = (key: string, en: string, hi: string, name: string) => column(key, en, hi, `property.identity.${name}`);

export const COLUMNS: Column[] = [
  column("intent", "Sale or rent", "बिक्री या किराया", "intent"),
  column("seller_role", "Your role", "आपकी भूमिका", "sellerRole"),
  column("type", "Property type", "संपत्ति का प्रकार", "property.type"),
  column("place", "Locality or village", "मोहल्ला या गाँव", "property.localityId"),
  column("district", "District", "ज़िला", "property.district"),
  column("address", "Address", "पता", "property.typedAddress"),
  column("pin_code", "PIN code", "पिन कोड", "property.pinCode"),
  column("latitude", "Latitude", "अक्षांश", "property.latitude", "number"),
  column("longitude", "Longitude", "देशांतर", "property.longitude", "number"),
  column("area", "Area", "क्षेत्रफल", "property.area.value", "number"),
  column("area_unit", "Area unit", "क्षेत्रफल की इकाई", "property.area.unit"),
  column("bedrooms", "Bedrooms", "शयन कक्ष", "property.bedrooms", "number"),
  column("area_name", "Colony or society", "कॉलोनी या सोसाइटी", "property.areaName"),
  column("project_name", "Project name", "प्रोजेक्ट का नाम", "property.projectName"),
  column("project", "Project of the flat", "फ़्लैट का प्रोजेक्ट", "property.projectId"),
  known("ulpin", "ULPIN", "यूएलपिन", "ulpin"),
  known("khasra", "Khasra number", "खसरा नंबर", "khasra"),
  known("plot", "Plot number", "प्लॉट नंबर", "plot"),
  known("building", "Building", "इमारत", "building"),
  known("tower", "Tower", "टावर", "tower"),
  known("floor", "Floor of the unit", "यूनिट की मंज़िल", "floor"),
  known("unit", "Flat or unit number", "फ़्लैट या यूनिट नंबर", "unit"),
  known("municipal_number", "Municipal number", "नगर निगम नंबर", "municipalNumber"),
  known("ward", "Ward", "वार्ड", "ward"),
  known("street", "Street", "गली", "street"),
  known("house", "House number", "मकान नंबर", "house"),
  known("rera_number", "RERA number", "रेरा नंबर", "reraNumber"),
  column("boundary", "Boundary", "सीमा", "property.boundary", "boundary"),
  fact("land_use", "Land use", "ज़मीन का उपयोग", "landUse"),
  fact("diverted", "Land use changed", "डायवर्टेड", "diverted", "yes"),
  fact("part_of_khasra", "Part of the khasra", "खसरे का हिस्सा", "partOfKhasra", "yes"),
  fact("road_width_ft", "Road width in feet", "सड़क की चौड़ाई फ़ुट में", "roadWidthFt", "number"),
  fact("facing", "Facing", "दिशा", "facing"),
  fact("water", "Water", "पानी", "water"),
  fact("electricity", "Electricity", "बिजली", "electricity", "yes"),
  fact("bathrooms", "Bathrooms", "स्नानघर", "bathrooms", "number"),
  fact("floor_number", "Floor", "मंज़िल", "floor", "number"),
  fact("total_floors", "Floors in the building", "इमारत की कुल मंज़िलें", "totalFloors", "number"),
  fact("furnishing", "Furnishing", "फ़र्नीचर", "furnishing"),
  fact("built_year", "Year built", "निर्माण का साल", "builtYear", "number"),
  fact("parking", "Parking places", "पार्किंग", "parking", "number"),
  fact("ready_by", "Ready by", "कब तक तैयार", "readyBy", "date"),
  fact("total_units", "Total units", "कुल यूनिट", "totalUnits", "number"),
  fact("no_rera_reason", "Why no RERA number", "रेरा नंबर न होने का कारण", "noReraReason"),
  column("price", "Price in rupees", "कीमत रुपये में", "terms.pricePaise", "money"),
  column("deposit", "Deposit in rupees", "जमा राशि रुपये में", "terms.depositPaise", "money"),
  column("maintenance", "Maintenance in rupees", "रखरखाव रुपये में", "terms.maintenancePaise", "money"),
  column("brokerage", "Brokerage in rupees", "दलाली रुपये में", "terms.brokeragePaise", "money"),
  column("available_from", "Available from", "कब से उपलब्ध", "terms.availableFrom", "date"),
  column("notice_days", "Notice period in days", "नोटिस अवधि दिनों में", "terms.noticePeriodDays", "number"),
  column("description", "Description", "विवरण", "terms.description"),
  column("tribal_land", "Tribal land", "आदिवासी ज़मीन", "terms.tribalLand"),
  column("all_owners_agree", "All owners agree", "सभी मालिक सहमत", "terms.ownership.allAgree"),
  column("owner_died", "An owner has died", "किसी मालिक की मृत्यु", "terms.ownership.ownerDied"),
  column("loan", "Loan on the property", "संपत्ति पर कर्ज़", "terms.ownership.loan"),
  column("court_case", "Court case or dispute", "मुकदमा या विवाद", "terms.ownership.courtCase"),
  column("pictures", "Pictures", "तस्वीरें", "pictures", "names"),
];

/** The column a field error belongs to. */
export const columnOf = (field: string) =>
  COLUMNS.find((column) => field === column.field || field.startsWith(`${column.field}.`)) ??
  COLUMNS.find((column) => field && column.field.startsWith(`${field}.`));

/** The mark keeps Hindi readable in spreadsheet programs. */
export const template = (lang: "en" | "hi") => `\uFEFF${COLUMNS.map((column) => column[lang]).join(",")}\r\n`;

/** Hindi words that are accepted beside the English ones. */
const WORDS: Record<string, string> = {
  बिक्री: "sale",
  किराया: "rent",
  हाँ: "yes",
  हां: "yes",
  नहीं: "no",
};
const CHOICES = new Set([
  "intent",
  "seller_role",
  "type",
  "area_unit",
  "land_use",
  "facing",
  "water",
  "furnishing",
  "tribal_land",
  "all_owners_agree",
  "owner_died",
  "loan",
  "court_case",
]);

const word = (text: string) => WORDS[text] ?? text.toLowerCase();

/** Digits in groups, as in India (12,34,567) or in thousands. */
const GROUPS = /^-?\d{1,3}(,\d{2,3})*,\d{3}(\.\d+)?$/;

/**
 * A number of a file with semicolons, whose commas may be decimal marks. "1200,5" can only be a decimal and
 * "45,00,000" only groups. "1,200" can be both, so it stays as it is and is refused.
 */
function withoutCommas(text: string): string {
  const commas = text.split(",").length - 1;
  if (!commas) return text;
  if (GROUPS.test(text) && (commas > 1 || text.includes("."))) return text.replace(/,/g, "");
  return /^-?\d+,(\d{1,2}|\d{4,})$/.test(text) || /^-?\d{4,},\d+$/.test(text) ? text.replace(",", ".") : text;
}

/** A value that cannot be read is passed on as it is, so that the same rule as for the form refuses it. */
function value(column: Column, text: string, mark: string): unknown {
  const plain = mark === ";" ? withoutCommas(text.trim()) : text.replace(/,/g, "").trim();
  const amount = plain && Number.isFinite(Number(plain)) ? Number(plain) : text;
  switch (column.kind) {
    case "number":
      return amount;
    case "money":
      return typeof amount === "number" ? Math.round(amount * 100) : amount;
    case "yes":
      return { yes: true, no: false }[word(text)] ?? text;
    case "date": {
      const [, day, month, year] = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text) ?? [];
      return year ? `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}` : text;
    }
    // Corners as "longitude latitude", one after the other with a bar between.
    case "boundary":
      return text.split("|").map((corner) => corner.trim().split(/\s+/).map(Number));
    default:
      return CHOICES.has(column.key) ? word(text) : text;
  }
}

export interface Line {
  /** The row as a spreadsheet numbers it. */
  line: number;
  /** The request of the listing form, with the place still as it was written. */
  facts: Record<string, unknown>;
  place: string;
  pictures: string[];
}

export type FileFault = "empty" | "columns" | "rows";

export function readFile(text: string): { lines: Line[] } | { fault: FileFault; names?: string[] } {
  const first = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0]!;
  // A spreadsheet of a language that writes decimals with a comma saves with semicolons.
  const mark = first.split(";").length > first.split(",").length ? ";" : ",";
  const [header = [], ...rows] = readCsv(text, mark);
  const names = header.map((name) => name.toLowerCase());
  const columns = names.map((name) => COLUMNS.find((c) => [c.key, c.en.toLowerCase(), c.hi].includes(name)));
  const unknown = header.filter((name, at) => name && !columns[at]);
  if (unknown.length) return { fault: "columns", names: unknown };
  const lines = rows.flatMap((cells, at): Line[] => {
    if (cells.every((cell) => !cell)) return [];
    const facts: Record<string, unknown> = {};
    let place = "";
    let pictures: string[] = [];
    columns.forEach((column, index) => {
      const cell = cells[index] ?? "";
      if (!column || !cell) return;
      if (column.key === "place") place = cell;
      else if (column.kind === "names") {
        pictures = cell
          .split(/[|;]/)
          .map((name) => name.trim())
          .filter(Boolean);
      } else set(facts, column.field, value(column, cell, mark));
    });
    return [{ line: at + 2, facts: completed(facts), place, pictures }];
  });
  if (!lines.length) return { fault: "empty" };
  return lines.length > settings.imports.rows ? { fault: "rows" } : { lines };
}

function set(into: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split(".");
  const last = parts.pop()!;
  let at = into;
  for (const part of parts) {
    at[part] ??= {};
    at = at[part] as Record<string, unknown>;
  }
  at[last] = value;
}

/** What the form fills in by itself. */
function completed(facts: Record<string, unknown>) {
  const property = (facts.property ?? {}) as Record<string, unknown>;
  property.identity ??= {};
  property.locationFrom = "map";
  property.area = { unit: "sqft", ...(property.area as object) };
  return { ...facts, property, terms: facts.terms ?? {} };
}
