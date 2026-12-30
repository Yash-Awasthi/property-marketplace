/** What the daily tasks measured (clock/budgets.ts, clock/approval-time.ts). */
import { bySystem } from "./acting.ts";
import { type Db, sql } from "./db.ts";

export const budgets = bySystem(async (db: Db) => {
  const { rows } = await sql<{ details: Record<string, { sale?: number[]; rent?: number[] }> }>`
    select details from system_run where name = 'city-budgets'`.execute(db);
  return rows[0]?.details ?? {};
});

export const approvalHours = bySystem(async (db: Db): Promise<number | null> => {
  const { rows } = await sql<{ hours: number | null }>`
    select (details ->> 'hours')::int as hours from system_run where name = 'approval-hours'`.execute(db);
  return rows[0]?.hours ?? null;
});
