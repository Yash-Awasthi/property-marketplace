import { z } from "zod";
import { type RawBuilder, sql } from "../../db.ts";
import { isSimple, type Point, polygonText } from "../../geo.ts";
import { PROPERTY_TYPES } from "../../matching.ts";

export const number = z.coerce.number<string>();
export const list = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(item));

/** The web address of a search holds exactly these, so a copied link shows the same search. */
export const filters = z.strictObject({
  intent: z.enum(["sale", "rent"]).default("sale"),
  type: list(z.enum(PROPERTY_TYPES)).optional(),
  locality: list(z.uuid()).optional(),
  minPrice: number.int().min(0).optional(),
  maxPrice: number.int().min(1).optional(),
  minArea: number.positive().optional(),
  maxArea: number.positive().optional(),
  bedrooms: number.int().min(0).max(50).optional(),
  seller: z.enum(["owner", "representative", "broker", "builder"]).optional(),
  /** west,south,east,north */
  box: list(z.string())
    .pipe(z.tuple([number, number, number, number]))
    .optional(),
  /** lng,lat;lng,lat;... as drawn on the map */
  shape: z
    .string()
    .max(4000)
    .transform((value) => value.split(";").map((pair) => pair.split(",").map(Number)))
    .pipe(
      z
        .array(z.tuple([z.number().min(68).max(98), z.number().min(6).max(38)]))
        .min(3)
        .max(100),
    )
    .refine((ring) => isSimple(ring as Point[]), "The drawn lines cross")
    .optional(),
  /** Within this many kilometres of a chosen place such as an office. */
  near: list(z.string())
    .pipe(z.tuple([number, number]))
    .optional(),
  within: number.positive().max(100).default(5),
  sort: z.enum(["best", "newest", "price_low", "price_high"]).default("best"),
});
export type Filters = z.infer<typeof filters>;

export const and = (parts: RawBuilder<unknown>[]) => sql.join(parts, sql` and `);

export function conditions(input: Partial<Filters> & { intent: Filters["intent"] }): RawBuilder<unknown>[] {
  const parts: RawBuilder<unknown>[] = [
    sql`o.status = 'live'`,
    sql`o.intent = ${input.intent}::offer_intent`,
    sql`p.status <> 'merged'`,
  ];
  if (input.type?.length) parts.push(sql`p.type = any(${input.type}::property_type[])`);
  if (input.locality?.length) parts.push(sql`p.locality_id = any(${input.locality}::uuid[])`);
  if (input.minPrice !== undefined) parts.push(sql`o.price_paise >= ${input.minPrice}`);
  if (input.maxPrice !== undefined) parts.push(sql`o.price_paise <= ${input.maxPrice}`);
  if (input.minArea !== undefined) parts.push(sql`p.area_sqft >= ${input.minArea}`);
  if (input.maxArea !== undefined) parts.push(sql`p.area_sqft <= ${input.maxArea}`);
  if (input.bedrooms !== undefined) parts.push(sql`p.bedrooms >= ${input.bedrooms}`);
  if (input.seller) parts.push(sql`o.seller_role = ${input.seller}::seller_role`);
  if (input.box) {
    const [west, south, east, north] = input.box;
    parts.push(sql`point(p.longitude, p.latitude) <@ box(point(${west}, ${south}), point(${east}, ${north}))`);
  }
  if (input.shape) parts.push(sql`point(p.longitude, p.latitude) <@ ${polygonText(input.shape as Point[])}::polygon`);
  if (input.near) {
    const [lng, lat] = input.near;
    const reachLat = (input.within ?? 5) / 111.2;
    const reachLng = reachLat / Math.cos((lat * Math.PI) / 180);
    parts.push(
      sql`point(p.longitude, p.latitude) <@ box(point(${lng - reachLng}, ${lat - reachLat}), point(${lng + reachLng}, ${lat + reachLat}))`,
    );
    parts.push(sql`((p.longitude - ${lng}) / ${reachLng}) ^ 2 + ((p.latitude - ${lat}) / ${reachLat}) ^ 2 <= 1`);
  }
  return parts;
}
