import { asSystem } from "../../acting.ts";
import { type Db, type RawBuilder, sql } from "../../db.ts";
import { filtersOff, settings } from "../../settings.ts";
import { and, CHOICES, FACETS, type Facet, type Filters, facetConditions } from "./filters.ts";
import { countOf } from "./query.ts";
import { FACTS, fromRows, rowConditions } from "./rows.ts";

/** Rows that are looked at once for all choices together. In a larger result the common choices are over the limit anyway. */
const SAMPLE = 20_000;

/** Of offers, not of the property, so it cannot be counted from the columns. */
const ALONE: Facet = "noBrokerage";

export const offered = () => FACETS.filter((facet) => !filtersOff.has(facet));

/** How the filter looks with only this choice. */
const only = (facet: Facet, choice: string) =>
  ({ [facet]: ["beds", "furnishing", "floor", "facing"].includes(facet) ? [choice] : choice }) as Partial<Filters>;

/**
 * How many results each choice would give, together with the filters of the other groups. Counting stops above what a
 * search can list, so a number above `most` says only that there are more.
 */
export async function facetCounts(db: Db, input: Filters): Promise<Partial<Record<Facet, Record<string, number>>>> {
  const most = settings.searchMost + 1;
  const all = offered().flatMap((facet) => CHOICES[facet].map((choice) => ({ facet, choice: choice as string })));
  const found: Partial<Record<Facet, Record<string, number>>> = {};
  const put = ({ facet, choice }: (typeof all)[number], count: number) => {
    found[facet] = { ...found[facet], [choice]: Math.min(count, most) };
  };
  let left = all;
  const rows = await fromRows(db);
  if (rows) {
    const base: Partial<Filters> = { ...input };
    for (const facet of FACETS) if (facet !== ALONE) delete base[facet];
    const chosen = facetConditions(input, FACTS);
    const counted = all.filter(({ facet }) => facet !== ALONE);
    const counts = counted.map(({ facet, choice }, at) => {
      const others = Object.entries(chosen).flatMap(([name, condition]) => (name === facet ? [] : [condition]));
      const own = facetConditions(only(facet, choice), FACTS)[facet] as RawBuilder<unknown>;
      return sql`count(*) filter (where ${and([own, ...others])})::int as ${sql.raw(`choice${at}`)}`;
    });
    const { rows: answers } = await sql<Record<string, number>>`
      select count(*)::int as looked, ${sql.join(counts)} from (
        select s.marks, s.type, s.built_year, s.ready_by, s.latest from search_row s
        where ${and(rowConditions({ ...base, intent: input.intent }))} limit ${SAMPLE + 1}
      ) s`.execute(db);
    const answer = answers[0]!;
    const whole = answer.looked! <= SAMPLE;
    const known = counted.filter((_, at) => whole || answer[`choice${at}`]! >= most);
    for (const one of known) put(one, answer[`choice${counted.indexOf(one)}`]!);
    left = all.filter((one) => !known.includes(one));
  }
  if (left.length) {
    const counts = left.map(
      ({ facet, choice }, at) =>
        sql`(${countOf({ ...input, [facet]: undefined, ...only(facet, choice) }, rows)}) as ${sql.raw(`choice${at}`)}`,
    );
    const query = sql<Record<string, number>>`select ${sql.join(counts)}`;
    const { rows: answers } = await asSystem(() => query.execute(db));
    for (const [at, one] of left.entries()) put(one, answers[0]![`choice${at}`]!);
  }
  return found;
}
