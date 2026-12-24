import { z } from "zod";
import { sql } from "./db.ts";

/** Where the next page starts: the time and id of the last row of this one. */
export const cursor = z
  .string()
  .regex(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z)?_[0-9a-f-]{36}$/)
  .transform((value) => {
    const [at, id] = value.split("_") as [string, string];
    return { at: at || null, id };
  })
  .pipe(z.object({ at: z.string().nullable(), id: z.uuid() }));

export type Cursor = z.output<typeof cursor>;

/** A time as text with its microseconds, which a Date would lose. */
export const exactTime = (column: string) =>
  sql<string | null>`to_char(${sql.ref(column)} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** Takes rows read one past the page size. */
export function page<T extends { id: string; cursorAt: string | null }>(rows: T[], size: number) {
  const shown = rows.slice(0, size);
  const last = shown.at(-1);
  return {
    items: shown.map(({ cursorAt, ...row }) => row),
    next: rows.length > size && last ? `${last.cursorAt ?? ""}_${last.id}` : null,
  };
}

/** Text typed into a search box. */
export const search = z.string().trim().max(80).optional();
