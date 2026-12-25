import { sql } from "./db.ts";

/** A licence or a registration ends with the day in India, whatever the clock of the database shows. */
export const today = sql<string>`(now() at time zone 'Asia/Kolkata')::date`;
