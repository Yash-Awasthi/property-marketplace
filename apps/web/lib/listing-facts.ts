/** The further facts that the listing form asks for, by the type of the property. */
export const NUMBERS = [
  "roadWidthFt",
  "bathrooms",
  "floor",
  "totalFloors",
  "builtYear",
  "parking",
  "totalUnits",
  "carpetSqft",
  "builtUpSqft",
  "floorPlateSqft",
  "powerKw",
  "lifts",
];
export const YES_NO = ["diverted", "partOfKhasra", "electricity", "fireApproval", "laundry", "cleaning", "internet"];
export const OPTIONS: Record<string, string[]> = {
  landUse: ["residential", "commercial", "industrial", "agricultural"],
  facing: ["n", "ne", "e", "se", "s", "sw", "w", "nw"],
  water: ["municipal", "borewell", "both", "none"],
  furnishing: ["none", "part", "full"],
  areaKind: ["carpet", "built_up", "super_built_up"],
  fitOut: ["bare_shell", "warm_shell", "fitted"],
  meals: ["none", "breakfast", "two", "three"],
  forWhom: ["women", "men", "everyone"],
  formerUse: ["shop", "office", "food", "clinic", "school", "storage", "workshop", "never_used"],
};
const AREAS = ["areaKind", "carpetSqft", "builtUpSqft", "floorPlateSqft"];
const BUSINESS = ["powerKw", "lifts", "fireApproval", "fitOut", "formerUse"];
export const FACTS: Record<string, string[]> = {
  plot: ["landUse", "diverted", "partOfKhasra", "roadWidthFt", "facing", "water", "electricity"],
  farmland: ["landUse", "diverted", "partOfKhasra", "roadWidthFt", "water", "electricity"],
  project: ["totalUnits", "readyBy", "noReraReason"],
  home: ["bathrooms", "totalFloors", "furnishing", "builtYear", "parking", "facing", "water", "electricity"],
  flat: ["bathrooms", "floor", "totalFloors", "furnishing", "builtYear", "parking", "facing", "water"],
  pg: [
    "forWhom",
    "meals",
    "laundry",
    "cleaning",
    "internet",
    "closesAt",
    "furnishing",
    "parking",
    "water",
    "electricity",
  ],
  building: [...AREAS, "totalFloors", "builtYear", "parking", ...BUSINESS, "water", "electricity"],
  commercial_unit: [...AREAS, "floor", "totalFloors", "furnishing", "builtYear", "parking", ...BUSINESS, "electricity"],
};

/** What was typed, in the form the server reads: numbers and yes or no are not sent as text. */
export function factsOf(type: string, typed: Record<string, string>): Record<string, unknown> {
  const facts: Record<string, unknown> = {};
  for (const key of FACTS[type] ?? []) {
    const value = typed[key]?.trim();
    if (!value) continue;
    facts[key] = NUMBERS.includes(key) ? Number(value) : YES_NO.includes(key) ? value === "true" : value;
  }
  return facts;
}
