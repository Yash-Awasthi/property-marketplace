import { z } from "zod";
import { lock, sql, type Trx } from "./db.ts";
import type { PropertyType } from "./db-types.ts";
import { AppError } from "./errors.ts";
import { areaSqft, contains, degreesFor, isSimple, metresBetween, type Point, polygonText, SQFT } from "./geo.ts";
import type { Person } from "./http.ts";
import { buildingKey, numberKey, plain, soundKey } from "./names.ts";
import { LAND, settings, UNITS } from "./settings.ts";

export const PROPERTY_TYPES = [
  "home",
  "flat",
  "building",
  "commercial_unit",
  "plot",
  "farmland",
  "project",
] as const satisfies PropertyType[];

const short = z.string().trim().min(1).max(60);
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
});

const identityInput = z.strictObject({
  ulpin: z
    .string()
    .transform((value) => plain(value).toUpperCase().replace(/\s/g, ""))
    .pipe(z.string().regex(/^[A-Z0-9]{14}$/, "ULPIN has 14 letters and digits"))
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
    pinCode: z.string().regex(/^[1-9]\d{5}$/, "PIN code has 6 digits"),
    longitude: point.def.items[0],
    latitude: point.def.items[1],
    locationFrom: z.enum(["map", "device"]),
    area: z.object({ value: z.number().positive().max(1e9), unit: z.enum(Object.keys(SQFT) as (keyof typeof SQFT)[]) }),
    bedrooms: z.int().min(0).max(50).optional(),
    boundary: z.array(point).min(3).max(200).optional(),
    details: propertyFacts.default({}),
    identity: identityInput,
  })
  .superRefine((input, ctx) => {
    const need = (field: string, message: string) => ctx.addIssue({ code: "custom", path: field.split("."), message });
    const { identity } = input;
    if (LAND.has(input.type)) {
      if (!identity.khasra && !identity.ulpin) need("identity.khasra", "Enter the khasra or survey number");
      if (input.details.partOfKhasra && !input.boundary)
        need("boundary", "Draw the part of the khasra you are offering");
    } else if (UNITS.has(input.type)) {
      if (!identity.building) need("identity.building", "Enter the building or project name");
      if (!identity.unit) need("identity.unit", "Enter the flat or unit number");
      if (/\b(?:flat|unit|door|shop|office)\s*(?:no\.?|number|#)?\s*[a-z]?-?\d+/i.test(plain(input.typedAddress))) {
        need("typedAddress", "Leave out the flat or unit number. It stays private");
      }
    } else if (input.type === "project") {
      if (!identity.reraNumber && !input.details.noReraReason) {
        need("identity.reraNumber", "Enter the RERA number, or say why the project does not need one");
      }
    } else if (!identity.municipalNumber && !(identity.house && (identity.street || identity.ward))) {
      need("identity.house", "Enter the municipal number, or the house number with its street or ward");
    }
    if (input.boundary) {
      if (!isSimple(input.boundary)) need("boundary", "The sides of the boundary cross each other");
      else if (!contains(input.boundary, [input.longitude, input.latitude])) {
        need("boundary", "The pin must be inside the boundary");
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
}

type Identity = { kind: "khasra" | "ulpin" | "unit" | "municipal" | "rera_project"; key: string };

/** Keys that are equal only when two people describe the same real place. */
export function identityKeys(input: PropertyInput, place: Pick<Place, "officialCode" | "stateCode">): Identity[] {
  const { identity: id, type } = input;
  const keys: Identity[] = [];
  const add = (kind: Identity["kind"], ...parts: string[]) => keys.push({ kind, key: [kind, ...parts].join("|") });
  if (id.ulpin) add("ulpin", id.ulpin);
  if (LAND.has(type)) {
    const plot = id.plot ? numberKey(id.plot) : "";
    // A part without its own number has no exact key. Its boundary is compared instead.
    if (id.khasra && (plot || !input.details.partOfKhasra)) {
      add("khasra", place.officialCode, numberKey(id.khasra), ...(plot ? [plot] : []));
    }
  } else if (UNITS.has(type)) {
    const part = (value?: string) => (value ? numberKey(value) : "");
    add("unit", place.officialCode, buildingKey(id.building!), part(id.tower), part(id.floor), part(id.unit));
  } else if (type === "project") {
    if (id.reraNumber)
      add(
        "rera_project",
        place.stateCode,
        plain(id.reraNumber)
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, ""),
      );
  } else if (id.municipalNumber) {
    add("municipal", place.officialCode, "number", numberKey(id.municipalNumber));
  } else {
    add("municipal", place.officialCode, soundKey(id.street ?? ""), numberKey(id.ward ?? ""), numberKey(id.house!));
  }
  return keys;
}

/** The part of a key that sets it apart from its neighbours, whatever the spelling around it. */
function ownNumber(key: string): [scheme: string, number: string] {
  const [kind, , third, fourth, fifth, sixth] = key.split("|");
  if (kind === "ulpin") return [kind, key];
  if (kind === "unit") return [kind, `${fourth}|${sixth}`];
  if (kind === "municipal") return third === "number" ? ["number", fourth!] : ["house", fifth!];
  return [kind!, `${third}|${fourth ?? ""}`];
}

export interface Candidate {
  id: string;
  typedAddress: string;
  areaSqft: number;
  latitude: number;
  longitude: number;
  metres: number;
  overlaps: boolean;
  score: number;
}

export async function findMatches(trx: Trx, input: PropertyInput, place: Place) {
  const keys = identityKeys(input, place);
  const exact = keys.length
    ? await trx
        .selectFrom("propertyIdentity")
        .where(
          "key",
          "in",
          keys.map(({ key }) => key),
        )
        .select("propertyId")
        .distinct()
        .execute()
    : [];
  if (exact.length) return { exact: exact.map((row) => row.propertyId), possible: [] };

  const land = LAND.has(input.type);
  const most = settings.matchMetres[land ? "land" : "building"];
  const reach = degreesFor(most, input.latitude);
  const outline = input.boundary ? polygonText(input.boundary, 0.03) : null;
  const near = await trx
    .selectFrom("property")
    .where("status", "!=", "merged")
    .where("type", "in", land ? ["plot", "farmland"] : [input.type])
    .where((eb) =>
      eb.or([
        sql<boolean>`point(longitude, latitude) <@ box(point(${input.longitude - reach}, ${input.latitude - reach}), point(${input.longitude + reach}, ${input.latitude + reach}))`,
        sql<boolean>`boundary && ${outline}::polygon`,
      ]),
    )
    .select((eb) => [
      "id",
      "typedAddress",
      "areaSqft",
      "latitude",
      "longitude",
      sql<boolean>`coalesce(boundary && ${outline}::polygon, false)`.as("overlaps"),
      sql<string[]>`array(select i.key from property_identity i where i.property_id = ${eb.ref("property.id")})`.as(
        "keys",
      ),
    ])
    .limit(200)
    .execute();

  const area = sqft(input.area);
  const mine = new Map(keys.map(({ key }) => ownNumber(key)));
  const possible: Candidate[] = [];
  for (const { keys: theirs, ...row } of near) {
    const metres = Math.round(metresBetween([input.longitude, input.latitude], [row.longitude, row.latitude]));
    const difference = Math.abs(row.areaSqft - area) / Math.max(row.areaSqft, area);
    // Units 301 and 302, or two khasra numbers, are known to be different unless their land overlaps.
    const knownDifferent = theirs.map(ownNumber).some(([scheme, number]) => (mine.get(scheme) ?? number) !== number);
    if (!row.overlaps && (knownDifferent || metres > most || difference > settings.matchArea)) continue;
    const score = row.overlaps ? 1 : 0.5 * (1 - metres / most) + 0.5 * (1 - difference / settings.matchArea);
    possible.push({ ...row, metres, score: Math.round(Math.min(1, Math.max(0, score)) * 1000) / 1000 });
  }
  return { exact: [], possible: possible.sort((a, b) => b.score - a.score).slice(0, 5) };
}

export async function findPlace(trx: Trx, id: string): Promise<Place> {
  const place = await trx
    .selectFrom("locality")
    .where("id", "=", id)
    .select(["id", "officialCode", "stateCode", "district", "latitude", "longitude", "radiusKm"])
    .executeTakeFirst();
  if (!place) throw new AppError("BAD_REQUEST", { fields: { localityId: "Choose a place from the list" } });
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

/** Finds the property these details describe, or creates it. Safe when two people submit at once. */
export async function joinOrCreate(trx: Trx, person: Person, input: PropertyInput, different: boolean) {
  const place = await findPlace(trx, input.localityId);
  refuseFarPin(place, input);
  const keys = identityKeys(input, place);
  // One order for everyone, so two submissions cannot wait for each other.
  for (const key of [...keys.map(({ key }) => key).sort(), `near|${place.id}`]) await lock(trx, key);

  const { exact, possible } = await findMatches(trx, input, place);
  if (exact[0]) return { propertyId: exact[0], joined: true };
  if (possible.length && !different) throw new AppError("POSSIBLE_MATCH", { extra: { candidates: possible } });

  const { id } = await trx
    .insertInto("property")
    .values({
      type: input.type,
      stateCode: place.stateCode,
      localityId: place.id,
      typedAddress: input.typedAddress,
      pinCode: input.pinCode,
      latitude: input.latitude,
      longitude: input.longitude,
      locationFrom: input.locationFrom,
      areaSqft: sqft(input.area),
      bedrooms: input.bedrooms ?? null,
      details: JSON.stringify({ ...input.details, area: input.area, identity: input.identity, addedBy: person.id }),
      boundary: input.boundary ? polygonText(input.boundary) : null,
      boundaryGeojson: input.boundary
        ? JSON.stringify({ type: "Polygon", coordinates: [[...input.boundary, input.boundary[0]]] })
        : null,
      privateUnit: input.identity.unit ?? null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  if (keys.length) {
    await trx
      .insertInto("propertyIdentity")
      .values(keys.map((key) => ({ ...key, propertyId: id })))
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
          signals: JSON.stringify({ metres: candidate.metres, overlaps: candidate.overlaps }),
          outcome: "waiting",
        })),
      )
      .execute();
  }
  return { propertyId: id, joined: false };
}

export const boundaryDiffers = (boundary: Point[], statedSqft: number) =>
  Math.abs(areaSqft(boundary) - statedSqft) / statedSqft > settings.boundaryAreaDifference;
