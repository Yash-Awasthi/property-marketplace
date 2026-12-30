import { z } from "zod";
import { sql, type Trx } from "./db.ts";

const bothLanguages = z.object({ en: z.array(z.string()), hi: z.array(z.string()) });

const pattern = z
  .string()
  .max(200)
  .refine((text) => {
    try {
      return new RegExp(text).source !== "";
    } catch {
      return false;
    }
  }, "This is not a pattern")
  .nullable();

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
  reminders: z.object({
    sale: bothLanguages,
    rent: bothLanguages,
    land: bothLanguages,
    /** Older versions have none. */
    project: bothLanguages.optional(),
  }),
  /** Which live checks land needs before it is public. `video`: a visit too when a reviewer asks. `asked`: one of the two, and only when a reviewer asks for it. */
  landChecks: z.enum(["video", "visit", "either", "both", "asked"]).default("both"),
  /** Property that a broker may offer without a RERA registration, when it is in no project. */
  brokerWithoutRera: z.array(z.enum(["home", "flat", "building", "commercial_unit", "plot", "farmland"])).default([]),
  /** Land that must come with a drawn boundary. */
  boundaryNeeded: z.array(z.enum(["plot", "farmland"])).default([]),
  /** What a registration number of this state looks like. */
  registrationFormat: z.object({ agent: pattern, project: pattern }).default({ agent: null, project: null }),
  /** Where anyone can look up a record. */
  officialLinks: z
    .array(z.object({ for: z.enum(["land", "rera"]), en: z.string(), hi: z.string(), url: z.url() }))
    .default([]),
  /** The register of this state may be asked by the program. Only with the leave of its owner. */
  registerLook: z.boolean().default(false),
});
/** Rules as they are written down. Fields with a first value may be left out. */
export type StateRules = z.input<typeof stateRules>;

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
