import { z } from "zod";
import { bySystem } from "./acting.ts";
import { lock, sql, type Trx } from "./db.ts";
import type { PropertyType } from "./db-types.ts";
import { AppError } from "./errors.ts";
import {
  areaSqft,
  contains,
  degreesFor,
  isSimple,
  metresBetween,
  type Point,
  polygonText,
  repeatsCorner,
  SQFT,
} from "./geo.ts";
import type { Person } from "./http.ts";
import { buildingKey, floorKey, namesUnit, numberKey, oneName, plain, soundKey, unitOf } from "./names.ts";
import { publicChanged } from "./public-change.ts";
import { LAND, settings, switches, UNITS } from "./settings.ts";
import { rulesFor } from "./state-rules.ts";
import { visibility, visibilityOf } from "./visibility.ts";

export const PROPERTY_TYPES = [
  "home",
  "flat",
  "building",
  "commercial_unit",
  "plot",
  "farmland",
  "project",
  "pg",
] as const satisfies PropertyType[];

const short = z.string().trim().min(1).max(60);
const sqftGiven = z
  .number()
  .positive()
  .max(1e7)
  .transform((value) => Math.round(value * 100) / 100);
const point = z.tuple([z.number().min(68).max(98), z.number().min(6).max(38)]);

export const propertyFacts = z.strictObject({
  landUse: z.enum(["residential", "commercial", "industrial", "agricultural"]).optional(),
  diverted: z.boolean().optional(),
  partOfKhasra: z.boolean().optional(),
  roadWidthFt: z.number().positive().max(500).optional(),
  facing: z.enum(["n", "ne", "e", "se", "s", "sw", "w", "nw"]).optional(),
  water: z.enum(["municipal", "borewell", "both", "none"]).optional(),
  electricity: z.boolean().optional(),
  bathrooms: z.int().min(0).max(50).optional(),
  floor: z.int().min(-5).max(200).optional(),
  totalFloors: z.int().min(0).max(200).optional(),
  furnishing: z.enum(["none", "part", "full"]).optional(),
  builtYear: z.int().min(1800).max(2100).optional(),
  parking: z.int().min(0).max(1000).optional(),
  readyBy: z.iso.date().optional(),
  totalUnits: z.int().min(1).max(100_000).optional(),
  noReraReason: z.string().trim().min(10).max(500).optional(),
  /** For shops, offices and whole buildings. Which area the size above is, because a rent for each square foot depends on it. */
  areaKind: z.enum(["carpet", "built_up", "super_built_up"]).optional(),
  carpetSqft: sqftGiven.optional(),
  builtUpSqft: sqftGiven.optional(),
  floorPlateSqft: sqftGiven.optional(),
  powerKw: z.number().min(0).max(100_000).optional(),
  lifts: z.int().min(0).max(200).optional(),
  fireApproval: z.boolean().optional(),
  fitOut: z.enum(["bare_shell", "warm_shell", "fitted"]).optional(),
  /** Of a paying guest house: what the price of a bed includes, and the rules of the house. */
  meals: z.enum(["none", "breakfast", "two", "three"]).optional(),
  laundry: z.boolean().optional(),
  cleaning: z.boolean().optional(),
  internet: z.boolean().optional(),
  /** When the gate closes at night. */
  closesAt: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  /** The one exception to the rule that no listing says who may live there. */
  forWhom: z.enum(["women", "men", "everyone"]).optional(),
  formerUse: z.enum(["shop", "office", "food", "clinic", "school", "storage", "workshop", "never_used"]).optional(),
});

const identityInput = z.strictObject({
  ulpin: z
    .string()
    .transform((value) => plain(value).toUpperCase().replace(/\s/g, ""))
    .refine((value) => /^[A-Z0-9]{14}$/.test(value), {
      error: "ULPIN has 14 letters and digits",
      params: { code: "ulpin" },
    })
    .optional(),
  khasra: short.optional(),
  plot: short.optional(),
  building: z.string().trim().min(1).max(120).optional(),
  tower: short.optional(),
  floor: short.optional(),
  unit: short.optional(),
  municipalNumber: short.optional(),
  ward: short.optional(),
  street: z.string().trim().min(1).max(120).optional(),
  house: short.optional(),
  reraNumber: short.optional(),
});

export const propertyInput = z
  .strictObject({
    type: z.enum(PROPERTY_TYPES),
    localityId: z.uuid(),
    typedAddress: z.string().trim().min(10).max(300),
    pinCode: z.string().refine((value) => /^[1-9]\d{5}$/.test(value), {
      error: "PIN code has 6 digits",
      params: { code: "pin_code" },
    }),
    /** The district the person has in mind, compared with that of the chosen place. */
    district: short.optional(),
    projectName: z.string().trim().min(1).max(120).optional(),
    /** Colony, society or sector, as the seller calls it. */
    areaName: z.string().trim().min(2).max(80).optional(),
    longitude: point.def.items[0],
    latitude: point.def.items[1],
    locationFrom: z.enum(["map", "device"]),
    area: z.object({ value: z.number().positive().max(1e9), unit: z.enum(Object.keys(SQFT) as (keyof typeof SQFT)[]) }),
    bedrooms: z.int().min(0).max(50).optional(),
    boundary: z.array(point).min(3).max(200).optional(),
    details: propertyFacts.default({}),
    identity: identityInput,
    /** The project on the site that a flat or shop belongs to. */
    projectId: z.uuid().optional(),
  })
  .superRefine((input, ctx) => {
    const need = (field: string, code: string, message: string) =>
      ctx.addIssue({ code: "custom", path: field.split("."), message, params: { code } });
    const { identity } = input;
    if (input.projectId && !UNITS.has(input.type)) {
      need("projectId", "wrong_choice", "Only a flat or a shop belongs to a project");
    }
    if (input.details.forWhom && (input.type !== "pg" || !switches.pgForWhom)) {
      need("details.forWhom", "wrong_choice", "A listing does not say who may live there");
    }
    const { carpetSqft, builtUpSqft } = input.details;
    if (carpetSqft && builtUpSqft && carpetSqft > builtUpSqft) {
      ctx.addIssue({
        code: "custom",
        path: ["details", "carpetSqft"],
        message: "The carpet area is not more than the built-up area",
        params: { code: "too_large", values: { most: builtUpSqft } },
      });
    }
    if (LAND.has(input.type)) {
      if (!identity.khasra && !identity.ulpin) {
        need("identity.khasra", "khasra_needed", "Enter the khasra or survey number");
      }
      if (input.details.partOfKhasra && !input.boundary) {
        need("boundary", "boundary_part", "Draw the part of the khasra you are offering");
      }
    } else if (UNITS.has(input.type)) {
      if (!identity.building) need("identity.building", "building_needed", "Enter the building or project name");
      if (!identity.unit) need("identity.unit", "unit_needed", "Enter the flat or unit number");
      const named = /\b(?:flat|unit|door|shop|office)\s*(?:no\.?|number|#)?\s*[a-z]?-?\d+/i;
      if (named.test(plain(input.typedAddress)) || namesUnit(input.typedAddress, identity.unit ?? "")) {
        need("typedAddress", "unit_in_address", "Leave out the flat or unit number. It stays private");
      }
    } else if (input.type === "project") {
      if (!input.projectName) need("projectName", "project_name_needed", "Enter the name of the project");
      if (!identity.reraNumber && !input.details.noReraReason) {
        need("identity.reraNumber", "rera_needed", "Enter the RERA number, or say why the project does not need one");
      }
    } else if (!identity.municipalNumber && !(identity.house && (identity.street || identity.ward))) {
      need("identity.house", "house_needed", "Enter the municipal number, or the house number with its street or ward");
    }
    if (input.boundary) {
      if (repeatsCorner(input.boundary))
        need("boundary", "boundary_repeated", "Two corners of the boundary are the same");
      else if (!isSimple(input.boundary)) {
        need("boundary", "boundary_crossed", "The sides of the boundary cross or lie on each other");
      } else if (!contains(input.boundary, [input.longitude, input.latitude])) {
        need("boundary", "boundary_pin", "The pin must be inside the boundary");
      }
    }
  });
export type PropertyInput = z.infer<typeof propertyInput>;

export const sqft = (area: PropertyInput["area"]) => Math.round(area.value * SQFT[area.unit] * 100) / 100;

export interface Place {
  id: string;
  officialCode: string;
  stateCode: string;
  district: string;
  latitude: number | null;
  longitude: number | null;
  radiusKm: number;
  pinCodes: string[];
}

type Identity = { kind: "khasra" | "ulpin" | "unit" | "municipal" | "rera_project"; key: string };

/** A registration number as its key holds it: letters and digits only. */
export const registrationKey = (number: string) =>
  plain(number)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

/** Keys that are equal only when two people describe the same real place. */
export function identityKeys(input: PropertyInput, place: Pick<Place, "officialCode" | "stateCode">): Identity[] {
  const { identity: id, type } = input;
  const keys: Identity[] = [];
  const add = (kind: Identity["kind"], ...parts: string[]) => keys.push({ kind, key: [kind, ...parts].join("|") });
  if (id.ulpin) add("ulpin", id.ulpin);
  // A paying guest house has a page of its own beside that of the building, which its owner may be selling.
  const house = type === "pg" ? ["pg"] : [];
  if (LAND.has(type)) {
    const plot = id.plot ? numberKey(id.plot) : "";
    // A part without its own number has no exact key. Its boundary is compared instead.
    if (id.khasra && (plot || !input.details.partOfKhasra)) {
      add("khasra", place.officialCode, numberKey(id.khasra), ...(plot ? [plot] : []));
    }
  } else if (UNITS.has(type)) {
    const { tower, unit } = unitOf(id.tower ?? "", id.unit!);
    const floor = id.floor ? floorKey(id.floor) : "";
    add("unit", place.officialCode, buildingKey(id.building!), tower, floor, unit);
  } else if (type === "project") {
    if (id.reraNumber) add("rera_project", place.stateCode, registrationKey(id.reraNumber));
  } else if (id.municipalNumber) {
    add("municipal", place.officialCode, ...house, "number", numberKey(id.municipalNumber));
  } else {
    add(
      "municipal",
      place.officialCode,
      ...house,
      soundKey(id.street ?? ""),
      numberKey(id.ward ?? ""),
      numberKey(id.house!),
    );
  }
  return keys;
}

/**
 * What two keys of the same kind say about two places. A part that one side left out is
 * unknown: that is a question for a person, never a difference.
 */
export function compareKeys(a: string, b: string): "same" | "different" | "unknown" | null {
  const [mine, theirs] = [a.split("|"), b.split("|")];
  const kind = mine[0];
  if (kind !== theirs[0]) return null;
  if (a === b) return "same";
  // Spelling can hide that two buildings or streets are one, so only numbers prove a difference.
  if (kind === "unit") {
    if (mine[3] && theirs[3] && mine[3] !== theirs[3]) return "different";
    return mayBeOneNumber(mine[5]!, theirs[5]!) ? "unknown" : "different";
  }
  const parts: Record<string, number[]> = {
    khasra: [2, 3],
    ulpin: [1],
    rera_project: [2],
    municipal: [4],
  };
  if (kind === "municipal") {
    const guest = [mine[2] === "pg", theirs[2] === "pg"];
    if (guest[0] !== guest[1]) return null;
    // The rest is written as for a house.
    if (guest[0]) for (const key of [mine, theirs]) key.splice(2, 1);
    const numbered = [mine[2] === "number", theirs[2] === "number"];
    if (numbered[0] !== numbered[1]) return null;
    if (numbered[0]) return "different";
  }
  const differs = parts[kind!]!.some((at) => mine[at] && theirs[at] && mine[at] !== theirs[at]);
  return differs ? "different" : "unknown";
}

/** The same digits, with the letters in another order or some of them left out. */
function mayBeOneNumber(a: string, b: string): boolean {
  const digits = (text: string) => text.replace(/\D/g, "");
  if (digits(a) !== digits(b)) return false;
  const [few, many] = [a, b].map((text) => Array.from(text.replace(/\d/g, ""))).sort((x, y) => x.length - y.length);
  return few!.every((letter) => {
    const at = many!.indexOf(letter);
    if (at >= 0) many!.splice(at, 1);
    return at >= 0;
  });
}

/** Everything whose key could turn out to be this one: the same flat number or khasra, with a part left out. */
function families(keys: Identity[]): { kind: Identity["kind"]; prefix: string }[] {
  return keys.flatMap(({ kind, key }) => {
    const parts = key.split("|");
    if (kind === "unit" || kind === "khasra") return [{ kind, prefix: parts.slice(0, 3).join("|") }];
    return [];
  });
}

export interface Candidate {
  id: string;
  typedAddress: string;
  areaSqft: number;
  latitude: number;
  longitude: number;
  metres: number;
  overlaps: boolean;
  /** A tower, floor or plot number is missing on one side. */
  unknown: boolean;
  score: number;
  /** Only a public one may be described to the person who asks. */
  public: boolean;
  /** Found by the number of a flat or house. */
  byNumber?: boolean;
}

/**
 * What the seller is asked about. A question about the number of a home that nobody can see
 * would tell that it is offered, so that one goes to staff only.
 */
export const questions = (possible: Candidate[]) => possible.filter((row) => row.public || !row.byNumber);

/**
 * What a stranger may learn. Of a draft or an offer in review, only that a likely match exists. Of a page
 * without its exact place no pin, and neither the distance nor the score, which would give it away.
 */
export async function tellCandidates(trx: Trx, possible: Candidate[]) {
  const open = possible.filter((row) => row.public);
  const seen = await visibilityOf(
    trx,
    open.map((row) => row.id),
  );
  return {
    candidates: open.map(({ public: _, byNumber: __, ...row }) => {
      const page = seen.get(row.id);
      if (page?.page === "public" && page.exactPlace) return row;
      const { latitude: _lat, longitude: _lng, metres: _metres, score: _score, ...rest } = row;
      return rest;
    }),
    hidden: possible.length - open.length,
  };
}

/** Types that can name one and the same place by a number of the state. */
const group = (type: PropertyType) =>
  LAND.has(type) ? "land" : UNITS.has(type) ? "unit" : type === "project" ? "project" : "house";

interface Holder {
  type: PropertyType;
  kind: string;
  latitude: number;
  longitude: number;
  building: string | null;
  street: string | null;
}

/**
 * What a property that holds one of our keys is to the one being entered. Numbers of land
 * and projects name one place. A flat or house number is used again, so name and pin decide.
 */
function holds(input: PropertyInput, held: Holder, path: string): "same" | "question" | null {
  const metres = metresBetween([input.longitude, input.latitude], [held.longitude, held.latitude]);
  if (held.kind === "ulpin") {
    if (group(held.type) !== group(input.type) || metres > settings.pinRefuseKm * 1000) {
      throw wrong(`${path}identity.ulpin`, "ulpin_place", "This ULPIN and the place on the map do not fit together");
    }
    // Many flats stand on one parcel.
    return UNITS.has(input.type) ? null : "same";
  }
  if (held.kind !== "unit" && held.kind !== "municipal") return "same";
  const unit = held.kind === "unit";
  const mine = (unit ? input.identity.building : input.identity.street) ?? "";
  const theirs = (unit ? held.building : held.street) ?? "";
  // A municipal number needs no street beside it.
  const named = !unit && !(mine && theirs) ? true : oneName(mine, theirs);
  return named && metres <= settings.sameMetres ? "same" : "question";
}

export const findMatches = bySystem(searchMatches);
async function searchMatches(
  trx: Trx,
  input: PropertyInput,
  place: Place,
  /** `different`: the seller says that a flat or house with this number is another one. */
  { path = "", different = false } = {},
) {
  const keys = identityKeys(input, place);
  const held = keys.length
    ? await trx
        .selectFrom("propertyIdentity")
        .innerJoin("property", "property.id", "propertyIdentity.propertyId")
        .where(
          "propertyIdentity.key",
          "in",
          keys.map(({ key }) => key),
        )
        .where("property.status", "!=", "merged")
        .select([
          "property.id",
          "property.type",
          "property.latitude",
          "property.longitude",
          "propertyIdentity.kind",
          sql<string | null>`property.details -> 'identity' ->> 'building'`.as("building"),
          sql<string | null>`property.details -> 'identity' ->> 'street'`.as("street"),
        ])
        .orderBy(sql`point(property.longitude, property.latitude) <-> point(${input.longitude}, ${input.latitude})`)
        .execute()
    : [];
  const exact = new Set<string>();
  /** Flats and houses that the number alone puts in question. */
  const byNumber = new Set<string>();
  for (const row of held) {
    const answer = holds(input, row, path);
    const shared = row.kind === "unit" || row.kind === "municipal";
    if (answer === "same" && !(different && shared)) exact.add(row.id);
    else if (answer) byNumber.add(row.id);
  }
  if (exact.size) return { exact: [...exact], possible: [] };

  const land = LAND.has(input.type);
  const most = settings.matchMetres[land ? "land" : "building"];
  const reach = degreesFor(most, input.latitude);
  const outline = input.boundary ? polygonText(input.boundary, 0.03) : null;
  const relatives = new Set<string>(byNumber);
  for (const { kind, prefix } of families(keys)) {
    const rows = await trx
      .selectFrom("property")
      .innerJoin("propertyIdentity", "propertyIdentity.propertyId", "property.id")
      .where("property.localityId", "=", place.id)
      .where("property.status", "!=", "merged")
      .where("propertyIdentity.kind", "=", kind)
      .where(sql<boolean>`starts_with(property_identity.key, ${prefix})`)
      .select(["property.id", "propertyIdentity.key"])
      .execute();
    for (const row of rows) {
      if (keys.some(({ key }) => compareKeys(key, row.key) === "unknown") && sameFamily(prefix, row.key)) {
        relatives.add(row.id);
        if (kind === "unit") byNumber.add(row.id);
      }
    }
  }
  const near = await trx
    .selectFrom("property")
    .where("status", "!=", "merged")
    // A flat may have been entered as a shop before, a home as a building.
    .where((eb) =>
      eb.or([
        eb("type", "in", land ? ["plot", "farmland"] : [input.type]),
        sql<boolean>`id = any(${[...byNumber]}::uuid[])`,
      ]),
    )
    .where((eb) =>
      eb.or([
        sql<boolean>`point(longitude, latitude) <@ box(point(${input.longitude - reach}, ${input.latitude - reach}), point(${input.longitude + reach}, ${input.latitude + reach}))`,
        sql<boolean>`boundary && ${outline}::polygon`,
        sql<boolean>`id = any(${[...relatives]}::uuid[])`,
      ]),
    )
    .select((eb) => [
      "id",
      "typedAddress",
      "areaSqft",
      "latitude",
      "longitude",
      sql<boolean>`boundary is not null`.as("drawn"),
      sql<boolean>`coalesce(boundary && ${outline}::polygon, false)`.as("overlaps"),
      sql<boolean>`exists (select 1 from offer o where o.property_id = ${eb.ref("property.id")} and o.status = 'live')`.as(
        "public",
      ),
      sql<string[]>`array(select i.key from property_identity i where i.property_id = ${eb.ref("property.id")})`.as(
        "keys",
      ),
    ])
    .orderBy(sql`id = any(${[...relatives]}::uuid[])`, "desc")
    .orderBy(sql`point(longitude, latitude) <-> point(${input.longitude}, ${input.latitude})`)
    .limit(300)
    .execute();

  const area = sqft(input.area);
  const possible: Candidate[] = [];
  for (const { keys: theirs, drawn, ...row } of near) {
    const metres = Math.round(metresBetween([input.longitude, input.latitude], [row.longitude, row.latitude]));
    const difference = Math.abs(row.areaSqft - area) / Math.max(row.areaSqft, area);
    // Two drawn parts of one khasra that do not overlap are two places.
    const apart = Boolean(outline && drawn && !row.overlaps);
    const unknown = relatives.has(row.id) && !apart;
    // Units 301 and 302, or two khasra numbers, are known to be different unless their land overlaps.
    const apartByNumber = theirs.some((key) => keys.some((own) => compareKeys(own.key, key) === "different"));
    const close = metres <= most && difference <= settings.matchArea;
    if (!row.overlaps && (apartByNumber || !(unknown || close))) continue;
    const near = 0.5 * (1 - metres / most) + 0.5 * (1 - difference / settings.matchArea);
    const score = row.overlaps ? 1 : Math.max(near, unknown ? 0.8 : 0);
    possible.push({
      ...row,
      metres,
      unknown,
      byNumber: byNumber.has(row.id),
      score: Math.round(Math.min(1, Math.max(0, score)) * 1000) / 1000,
    });
  }
  return { exact: [] as string[], possible: possible.sort((a, b) => b.score - a.score).slice(0, 5) };
}

/** The same khasra, not one that only begins with the same digits. */
const sameFamily = (prefix: string, key: string) => key === prefix || key.startsWith(`${prefix}|`);

const wrong = (field: string, code: string, message: string, values?: Record<string, string>) =>
  new AppError("BAD_REQUEST", {
    fields: { [field]: message },
    problems: { [field]: { code, ...(values && { values }) } },
  });

/** What only the chosen place and its state can say about the facts. `path` is where the facts stand in the request. */
export async function refuseWrongPlace(trx: Trx, place: Place, input: PropertyInput, path = ""): Promise<void> {
  refuseFarPin(place, input);
  if (place.pinCodes.length && !place.pinCodes.includes(input.pinCode)) {
    throw wrong(`${path}pinCode`, "pin_code_place", "This PIN code does not belong to the chosen place");
  }
  if (input.district && soundKey(input.district) !== soundKey(place.district)) {
    throw wrong(`${path}district`, "district_place", "The chosen place is in another district");
  }
  const needed = (await rulesFor(trx, place.stateCode))?.rules.boundaryNeeded ?? [];
  if (!input.boundary && (needed as string[]).includes(input.type)) {
    throw wrong(`${path}boundary`, "boundary_needed", "Draw the boundary. This state asks for it");
  }
  if (input.projectId) await refuseFarProject(trx, input, input.projectId, path);
}

/** Only an open project with a public page, close enough to the pin. */
async function refuseFarProject(
  trx: Trx,
  input: { longitude: number; latitude: number },
  projectId: string,
  path: string,
) {
  const project = await trx
    .selectFrom("property")
    .where("id", "=", projectId)
    .where("type", "=", "project")
    .where("status", "=", "open")
    .select(["latitude", "longitude"])
    .executeTakeFirst();
  const near =
    project &&
    metresBetween([input.longitude, input.latitude], [project.longitude, project.latitude]) <=
      settings.pinReviewKm * 1000;
  if (!near || (await visibility(trx, projectId)).page !== "public") {
    throw wrong(`${path}projectId`, "wrong_choice", "Choose a project near this place");
  }
}

/** What a seller may choose. Not a state or a district, which say too little. */
export const holdsProperties = sql<boolean>`(locality.kind in ('locality', 'city') and locality.merged_into is null)`;

/**
 * The place a new property is saved in. A city or a learned area stands for the official place nearest to the pin,
 * whose code goes into the keys of the property: chosen by two people in two ways, one property still has one key.
 */
export async function findListingPlace(
  trx: Trx,
  id: string,
  at: { longitude: number; latitude: number },
): Promise<Place & { areaName?: string }> {
  const chosen = await trx
    .selectFrom("locality")
    .where("id", "=", id)
    .where(holdsProperties)
    .select(["kind", "learned", "parentId", "nameEn"])
    .executeTakeFirst();
  if (!chosen) throw wrong("localityId", "place", "Choose a city, a locality or a village");
  const place = await findPlace(trx, id);
  if (chosen.kind === "locality" && !chosen.learned) return place;
  const town = chosen.learned ? chosen.parentId! : id;
  const { rows } = await sql<{ id: string; officialCode: string }>`
    select id, official_code from locality
    where (parent_id = ${town} and kind = 'locality' and not learned and merged_into is null) or id = ${town}
    order by id = ${town}, point(longitude, latitude) <-> point(${at.longitude}, ${at.latitude}) limit 1`.execute(trx);
  return { ...place, ...rows[0]!, ...(chosen.learned && { areaName: chosen.nameEn }) };
}

export async function findPlace(trx: Trx, id: string): Promise<Place> {
  const place = await trx
    .selectFrom("locality")
    .where("id", "=", id)
    .select(["id", "officialCode", "stateCode", "district", "latitude", "longitude", "radiusKm", "pinCodes"])
    .executeTakeFirst();
  if (!place) throw wrong("localityId", "place", "Choose a place from the list");
  return place;
}

/** Kilometres from the pin to the edge of its locality, or 0 inside it. */
export function kmOutside(place: Place, at: { longitude: number; latitude: number }): number {
  if (place.latitude === null || place.longitude === null) return 0;
  const km = metresBetween([place.longitude, place.latitude], [at.longitude, at.latitude]) / 1000;
  return Math.max(0, km - place.radiusKm);
}

export function refuseFarPin(place: Place, at: { longitude: number; latitude: number }): void {
  const km = kmOutside(place, at);
  if (km > settings.pinRefuseKm) throw new AppError("PIN_FAR", { extra: { km: Math.round(km) } });
}

/** Side of a map square in degrees, a little more than 500 metres. */
const SQUARE = 0.005;

/**
 * The squares in which a neighbour could be entered at this moment. People who list in
 * other parts of the same locality do not wait.
 */
function squares(input: PropertyInput): string[] {
  const reach = degreesFor(settings.matchMetres[LAND.has(input.type) ? "land" : "building"], input.latitude);
  const found = new Set<string>();
  const at = (value: number) => Math.floor(value / SQUARE);
  for (let x = at(input.longitude - reach); x <= at(input.longitude + reach); x++) {
    for (let y = at(input.latitude - reach); y <= at(input.latitude + reach); y++) found.add(`near|${x}|${y}`);
  }
  for (const [x, y] of input.boundary ?? []) found.add(`near|${at(x)}|${at(y)}`);
  return [...found];
}

/** A drawn boundary as maps read it: the first corner comes again as the last. */
export const outline = (boundary: NonNullable<PropertyInput["boundary"]>) => ({
  type: "Polygon",
  coordinates: [[...boundary, boundary[0]]],
});

/** The facts of a seller as they stand in the shared record. */
export const columnsOf = (input: PropertyInput, accountId: string) => ({
  typedAddress: input.typedAddress,
  pinCode: input.pinCode,
  latitude: input.latitude,
  longitude: input.longitude,
  locationFrom: input.locationFrom,
  areaSqft: sqft(input.area),
  bedrooms: input.bedrooms ?? null,
  projectName: input.projectName ?? null,
  ...(input.areaName && { areaName: input.areaName }),
  details: JSON.stringify({ ...input.details, area: input.area, identity: input.identity, addedBy: accountId }),
  boundary: input.boundary ? polygonText(input.boundary) : null,
  boundaryGeojson: input.boundary ? JSON.stringify(outline(input.boundary)) : null,
  privateUnit: input.identity.unit ?? null,
});

/** Finds the property these details describe, or creates it. Safe when two people submit at once. */
export const joinOrCreate = bySystem(joinOrAdd);
async function joinOrAdd(trx: Trx, person: Person, input: PropertyInput, different: boolean) {
  const place = await findListingPlace(trx, input.localityId, input);
  await refuseWrongPlace(trx, place, input, "property.");
  const keys = identityKeys(input, place);
  // One order for everyone, so two submissions cannot wait for each other.
  const names = [...keys.map(({ key }) => key), ...families(keys).map(({ prefix }) => `family|${prefix}`)];
  for (const key of [...names, ...squares(input)].sort()) await lock(trx, key);

  const { exact, possible } = await findMatches(trx, input, place, { path: "property.", different });
  if (exact[0]) return { propertyId: exact[0], joined: true };
  const ask = different ? [] : questions(possible);
  if (ask.length) throw new AppError("POSSIBLE_MATCH", { extra: await tellCandidates(trx, ask) });

  const { id } = await trx
    .insertInto("property")
    .values({
      type: input.type,
      stateCode: place.stateCode,
      localityId: place.id,
      ...columnsOf({ ...input, areaName: input.areaName ?? place.areaName }, person.id),
      projectId: input.projectId || null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (keys.length) {
    await trx
      .insertInto("propertyIdentity")
      .values(keys.map((key) => ({ ...key, propertyId: id })))
      // A flat does not take the ULPIN of its parcel from the one that has it.
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
  if (possible.length) {
    await trx
      .insertInto("matchDecision")
      .values(
        possible.map((candidate) => ({
          propertyId: id,
          candidateId: candidate.id,
          score: candidate.score,
          signals: JSON.stringify({
            metres: candidate.metres,
            overlaps: candidate.overlaps,
            unknown: candidate.unknown,
          }),
          outcome: "waiting",
        })),
      )
      .execute();
  }
  return { propertyId: id, joined: false };
}

/** For an offer added to a known property, where the facts with the project are not sent. */
export const checkProject = bySystem(async (trx: Trx, propertyId: string, projectId: string) => {
  const at = await trx
    .selectFrom("property")
    .where("id", "=", propertyId)
    .select(["latitude", "longitude"])
    .executeTakeFirstOrThrow();
  await refuseFarProject(trx, at, projectId, "");
});

/** A record from before its project was named takes the one a proven seller names. One that is set stays. */
export async function joinProject(trx: Trx, propertyId: string, claimed: string) {
  const { rows } = await sql<{ id: string }>`
    with recursive at as (
      select id, merged_into, status, type from property where id = ${claimed}
      union all select p.id, p.merged_into, p.status, p.type from property p join at on p.id = at.merged_into
    ) select id from at where status = 'open' and type = 'project'`.execute(trx);
  const project = rows[0];
  if (!project) return;
  const joined = await trx
    .updateTable("property")
    .set({ projectId: project.id })
    .where("id", "=", propertyId)
    .where("projectId", "is", null)
    .where("type", "in", [...UNITS] as PropertyType[])
    .returning("id")
    .executeTakeFirst();
  if (joined) await publicChanged(trx, [propertyId]);
}

export const boundaryDiffers = (boundary: Point[], statedSqft: number) =>
  Math.abs(areaSqft(boundary) - statedSqft) / statedSqft > settings.boundaryAreaDifference;
