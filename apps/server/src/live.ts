import { sql, type Trx } from "./db.ts";

export type LiveEvent =
  | { type: "message.new" | "conversation.read" | "call.changed" | "visit.changed"; to: string[]; data: unknown }
  | { type: "offer.changed"; property: string; data: unknown }
  | { type: "session.ended"; session: string };

/**
 * Tells every server process about a change, only if the transaction is kept.
 * PostgreSQL limits this to 8,000 bytes, so events carry ids and not content.
 */
export const announce = (trx: Trx, event: LiveEvent) =>
  sql`select pg_notify('live', ${JSON.stringify(event)})`.execute(trx);
