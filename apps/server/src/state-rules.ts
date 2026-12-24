import { z } from "zod";
import { sql, type Trx } from "./db.ts";

const bothLanguages = z.object({ en: z.array(z.string()), hi: z.array(z.string()) });

export const stateRules = z.strictObject({
  name: z.object({ en: z.string(), hi: z.string() }),
  /** Most months of rent that may be taken as deposit, in the named districts only. */
  deposit: z.object({ months: z.number().positive(), districts: z.array(z.string()) }).nullable(),
  /** Smallest piece of undiverted farmland that can be registered. */
  smallestFarmSqft: z.number().positive().nullable(),
  tribalLandReview: z.boolean(),
  /** Estimates only. Shown with the date of the rule set. */
  stampDutyPercent: z.object({ standard: z.number(), women: z.number() }).nullable(),
  registrationPercent: z.number().nullable(),
  /** Papers a careful buyer asks for. `kind` never changes, because sellers' papers point to it. */
  papers: z
    .array(
      z.object({
        kind: z.string().regex(/^[a-z0-9_]{2,40}$/),
        for: z.enum(["land", "building"]),
        en: z.string(),
        hi: z.string(),
      }),
    )
    .default([]),
  /** Who may buy farmland. Shown on every farmland page. */
  farmlandBuyers: z.object({ en: z.string(), hi: z.string() }).nullable().default(null),
  reminders: z.object({ sale: bothLanguages, rent: bothLanguages, land: bothLanguages }),
});
export type StateRules = z.infer<typeof stateRules>;

export async function rulesFor(trx: Trx, stateCode: string) {
  const row = await trx
    .selectFrom("stateRuleSet")
    .where("stateCode", "=", stateCode)
    .where("effectiveFrom", "<=", sql<string>`(now() at time zone 'Asia/Kolkata')::date`)
    .orderBy("version", "desc")
    .select(["id", "version", "openToPublic", "rules", "sources", "effectiveFrom"])
    .executeTakeFirst();
  return row && { ...row, rules: stateRules.parse(row.rules) };
}
