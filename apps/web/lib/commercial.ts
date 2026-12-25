/** What a business compares. */
export const isBusiness = (type: string) => type === "commercial_unit" || type === "building";

/** In the order they are shown. Each one is there, also when nobody has given it. */
export const BUSINESS_FACTS = [
  "carpetSqft",
  "builtUpSqft",
  "floorPlateSqft",
  "powerKw",
  "lifts",
  "parking",
  "fireApproval",
  "fitOut",
  "formerUse",
] as const;

type AreaKind = "carpet" | "built_up" | "super_built_up";
export interface Rate {
  /** Null: the seller did not say which area the size is. */
  kind: AreaKind | null;
  sqft: number;
  low: number;
  high: number;
}

/**
 * The price or rent for each square foot, once for every kind of area that is known. One rate without
 * its kind misleads: the same rent looks a third cheaper on the super built-up area.
 */
export function ratesOf(
  price: { low: number; high: number },
  areaSqft: number,
  details: Record<string, unknown>,
): Rate[] {
  const main = (details.areaKind as AreaKind | undefined) ?? null;
  const given: [AreaKind | null, unknown][] = [
    ["carpet", details.carpetSqft],
    ["built_up", details.builtUpSqft],
  ];
  const known = given.filter(([kind, sqft]) => typeof sqft === "number" && sqft > 0 && kind !== main);
  if (areaSqft > 0) known.push([main, areaSqft]);
  const order = ["carpet", "built_up", "super_built_up", null];
  return known
    .map(([kind, sqft]) => ({
      kind,
      sqft: sqft as number,
      low: price.low / (sqft as number),
      high: price.high / (sqft as number),
    }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
