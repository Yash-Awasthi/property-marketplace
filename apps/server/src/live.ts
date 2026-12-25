import { bySystem } from "./acting.ts";
import { type Db, now, sql, type Trx } from "./db.ts";
import { type AccountState, stateOf } from "./restriction.ts";

export type LiveEvent =
  | { type: "message.new" | "conversation.read" | "call.changed" | "visit.changed"; to: string[]; data: unknown }
  | { type: "call.signal"; to: string[]; data: { callId: string; [key: string]: unknown } }
  | { type: "offer.changed"; property: string; data: unknown }
  | { type: "session.ended"; session: string };

/**
 * Tells every server process about a change, only if the transaction is kept.
 * PostgreSQL limits this to 8,000 bytes, so events carry ids and not content.
 */
export const announce = (trx: Trx | Db, event: LiveEvent) =>
  sql`select pg_notify('live', ${JSON.stringify(event)})`.execute(trx);

const GROUP = 1000;

/**
 * Which of these sessions still hold, and the state of the account now. One query
 * takes at most 65,535 values, so they are asked in groups.
 */
export const checkSessions = bySystem(whichHold);
async function whichHold(db: Db, sessions: string[]) {
  const valid = new Map<string, AccountState>();
  const failed = new Set<string>();
  for (let start = 0; start < sessions.length; start += GROUP) {
    const group = sessions.slice(start, start + GROUP);
    try {
      const rows = await db
        .selectFrom("session")
        .innerJoin("account", "account.id", "session.accountId")
        .where("session.id", "in", group)
        .where("session.revokedAt", "is", null)
        .where("session.expiresAt", ">", now)
        .where("account.status", "in", ["active", "restricted"])
        .select(["session.id", "account.status", "account.deleteAfter"])
        .execute();
      for (const row of rows) valid.set(row.id, stateOf(row));
    } catch {
      for (const session of group) failed.add(session);
    }
  }
  return { valid, failed };
}
