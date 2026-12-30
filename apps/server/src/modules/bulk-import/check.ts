/** The test run: every problem of every row, and nothing else changes. */
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { problemOf } from "../../http.ts";
import {
  findListingPlace,
  findMatches,
  holdsProperties,
  identityKeys,
  propertyInput,
  refuseWrongPlace,
  registrationKey,
} from "../../matching.ts";
import { fullName } from "../../names.ts";
import { HOMES, UNITS } from "../../settings.ts";
import { brokerageOf, INTENTS, OPEN, ownershipOf, SELLER_ROLES, terms } from "../offers.ts";
import { columnOf, type Line } from "./columns.ts";
import type { Archive } from "./zip.ts";

interface Found {
  /** A code of the listing form, or an error code, which comes with its text. */
  code: string;
  values?: Record<string, string | number>;
  en?: string;
  hi?: string;
  [more: string]: unknown;
}

export type Problem = Found & {
  field: string;
  /** The heading of the column, in both languages. */
  column?: { en: string; hi: string };
};

export const listing = z.object({
  intent: z.enum(INTENTS),
  sellerRole: z.enum(SELLER_ROLES),
  property: propertyInput,
  terms: terms.partial(),
});

function problem(field: string, more: Found): Problem {
  const at = columnOf(field);
  return { ...more, field, ...(at && { column: { en: at.en, hi: at.hi } }) };
}

/** A refusal of the single listing, as problems of a row. */
export function problemsOf(error: AppError): Problem[] {
  const fields = Object.entries(error.problems ?? {});
  if (fields.length) return fields.map(([field, found]) => problem(field, { ...found }));
  return [problem("", { ...error.extra, code: error.code, en: error.text("en"), hi: error.text("hi") })];
}

function shapeProblems(error: z.ZodError): Problem[] {
  return error.issues.map((issue) => {
    const field = issue.path.join(".");
    const found = { ...problemOf(issue) };
    // The file says rupees, the form sends paise.
    if (columnOf(field)?.kind === "money" && found.values) {
      found.values = Object.fromEntries(Object.entries(found.values).map(([name, v]) => [name, Number(v) / 100]));
    }
    return problem(field, found);
  });
}

/** The locality or village by its official code or its name, in the district if the row says one. */
export async function placeId(trx: Trx, name: string, district?: string): Promise<string | null> {
  if (!name) return null;
  const rows = await trx
    .selectFrom("locality")
    .where(holdsProperties)
    .where(sql<boolean>`(official_code = ${name} or lower(name_en) = lower(${name}) or name_hi = ${name})`)
    .select(["id", "district"])
    // Many places share a name, so those of the named district come first.
    .orderBy(sql`lower(district) = lower(${district ?? ""})`, "desc")
    .orderBy("id")
    .limit(20)
    .execute();
  // A place of another district is still found when it is the only one, so that the district is named as wrong.
  const there = rows.filter((row) => row.district.toLowerCase() === district?.toLowerCase());
  const fitting = there.length ? there : rows;
  return fitting.length === 1 ? fitting[0]!.id : null;
}

/** The open project of this RERA number or name, when only one fits. */
async function projectId(trx: Trx, value: string): Promise<string | null> {
  const rows = await asSystem(() =>
    trx
      .selectFrom("property")
      .where("type", "=", "project")
      .where("status", "=", "open")
      .where(
        sql<boolean>`(lower(project_name) = lower(${value}) or exists (select 1 from property_identity i
          where i.property_id = property.id and i.kind = 'rera_project' and split_part(i.key, '|', 3) = ${registrationKey(value)}))`,
      )
      .select("id")
      .limit(2)
      .execute(),
  );
  return rows.length === 1 ? rows[0]!.id : null;
}

/** `seen` holds the places of the earlier rows of the file, which the listing would be refused for. */
export async function checkLine(trx: Trx, accountId: string, line: Line, seen: Set<string>): Promise<Problem[]> {
  const property = line.facts.property as Record<string, unknown>;
  const id = await placeId(trx, line.place, property.district as string | undefined);
  if (id) property.localityId = id;
  const project = property.projectId as string | undefined;
  const found = project ? await projectId(trx, project) : null;
  if (found) property.projectId = found;
  else delete property.projectId;
  const parsed = listing.safeParse(line.facts);
  const problems = parsed.success ? [] : shapeProblems(parsed.error);
  if (project && !found) problems.push(problem("property.projectId", { code: "wrong_choice" }));
  if (HOMES.has(String(property.type)) && property.bedrooms === undefined) {
    problems.push(problem("property.bedrooms", { code: "needed" }));
  }
  if (parsed.success) {
    const { sellerRole, intent, property: read, terms: given } = parsed.data;
    for (const rule of [
      () => brokerageOf(sellerRole, given, "terms.brokeragePaise"),
      () => ownershipOf({ type: read.type, intent }, given, "terms.ownership"),
    ]) {
      try {
        rule();
      } catch (error) {
        problems.push(...problemsOf(error as AppError));
      }
    }
  }
  if (!id) {
    const rest = problems.filter((found) => found.field !== "property.localityId");
    return [problem("property.localityId", { code: line.place ? "place" : "needed" }), ...rest];
  }
  const input = propertyInput.safeParse(property);
  if (!input.success) return problems;
  try {
    const place = await findListingPlace(trx, id, input.data);
    await refuseWrongPlace(trx, place, input.data, "property.");
    const intent = String(line.facts.intent);
    const { identity } = input.data;
    // Homes with one number in buildings or streets of other names are not twice in the file.
    const name = fullName((UNITS.has(input.data.type) ? identity.building : identity.street) ?? "");
    const keys = identityKeys(input.data, place).map(({ key }) => `${intent}|${key}|${name}`);
    const twice = keys.some((key) => seen.has(key));
    for (const key of keys) seen.add(key);
    const { exact } = await findMatches(trx, input.data, place, { path: "property." });
    const own =
      exact[0] && parsed.success
        ? await trx
            .selectFrom("offer")
            .where("propertyId", "=", exact[0])
            .where("sellerId", "=", accountId)
            .where("intent", "=", parsed.data.intent)
            .where("status", "in", [...OPEN])
            .select("id")
            .executeTakeFirst()
        : undefined;
    if (twice || own) problems.push(...problemsOf(new AppError("ALREADY_LISTED", { extra: { offerId: own?.id } })));
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    problems.push(...problemsOf(error));
  }
  return problems;
}

/** A named picture that the archive does not hold, or holds twice. */
export const pictureProblems = (archive: Archive, names: string[]): Problem[] =>
  names
    .filter((name) => !archive.find(name))
    .map((name) =>
      problem("pictures", {
        code: "picture_missing",
        values: { name },
        en: `The archive has no single picture named ${name}`,
        hi: `ZIP में ${name} नाम की एक ही तस्वीर नहीं है`,
      }),
    );
