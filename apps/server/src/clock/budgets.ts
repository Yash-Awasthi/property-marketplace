import { bySystem } from "../acting.ts";
import { type Db, sql } from "../db.ts";

/** 23,40,000 becomes 25,00,000: an amount that people would say. */
export function sayable(rupees: number): number {
  const unit = 10 ** Math.floor(Math.log10(rupees));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10];
  return (
    steps.reduce((best, step) => (Math.abs(step * unit - rupees) < Math.abs(best * unit - rupees) ? step : best)) * unit
  );
}

/** For each city three prices that a quarter, half and three quarters of its homes stay under. Nothing while there are few. */
export async function measureBudgets(db: Db, least = 20): Promise<void> {
  const { rows } = await sql<{ city: string; intent: "sale" | "rent"; quarters: number[] }>`
    select l.id as city, s.intent, percentile_cont(array[0.25, 0.5, 0.75]) within group (order by s.low / 100.0) as quarters
    from search_row s cross join lateral unnest(s.places) p join locality l on l.id = p and l.kind = 'city'
    where s.type <> 'pg' group by 1, 2 having count(*) >= ${least}`.execute(db);
  const cities: Record<string, Partial<Record<"sale" | "rent", number[]>>> = {};
  for (const { city, intent, quarters } of rows)
    cities[city] = { ...cities[city], [intent]: [...new Set(quarters.map((rupees) => sayable(Math.max(1, rupees))))] };
  await sql`insert into system_run (name, ran_at, details) values ('city-budgets', now(), ${JSON.stringify(cities)}::jsonb)
    on conflict (name) do update set ran_at = excluded.ran_at, details = excluded.details`.execute(db);
}

export const budgets = bySystem(async (db: Db) => {
  const { rows } = await sql<{ details: Record<string, { sale?: number[]; rent?: number[] }> }>`
    select details from system_run where name = 'city-budgets'`.execute(db);
  return rows[0]?.details ?? {};
});
