import { bySystem } from "../acting.ts";
import type { Trx } from "../db.ts";
import { findCall, finishCall, stopOutcome } from "./calls.ts";

/** The two live checks of land. Both are appointments: times are offered, staff accept one, staff record it. */
export type Kind = "video" | "visit";
export const TABLE = { video: "liveVideoCheck", visit: "siteVisit" } as const;

const JOIN_BEFORE = 15 * 60_000;
const JOIN_AFTER = 60 * 60_000;

const COMMON = [
  "id",
  "offerId",
  "proposedTimes",
  "scheduledAt",
  "acceptedAt",
  "cancelledAt",
  "result",
  "expiresAt",
  "note",
] as const;

/** Newest first. */
export function checksOf(trx: Trx, kind: Kind, by: "id" | "offerId", value: string) {
  if (kind === "video") {
    return trx
      .selectFrom("liveVideoCheck")
      .where(by, "=", value)
      .select(COMMON)
      .select(["reviewerId as staffId", "completedAt"])
      .orderBy("createdAt", "desc")
      .execute();
  }
  return trx
    .selectFrom("siteVisit")
    .where(by, "=", value)
    .select(COMMON)
    .select(["staffId", "visitedAt as completedAt"])
    .orderBy("createdAt", "desc")
    .execute();
}

export type Check = Awaited<ReturnType<typeof checksOf>>[number];

export const isWaiting = (check: Check) => check.result === "pending" && !check.cancelledAt && !check.completedAt;

export const waitingCheck = async (trx: Trx, kind: Kind, offerId: string) =>
  (await checksOf(trx, kind, "offerId", offerId)).find(isWaiting);

/** What the seller and staff are shown. */
export const shown = (kind: Kind, { offerId, staffId, note, ...check }: Check) => ({
  ...check,
  kind,
  reason: note,
});

// Only the seller and the reviewer of a check see its calls. That there is one also matters to whoever calls it off.
export const openCall = bySystem((trx: Trx, checkId: string) =>
  trx
    .selectFrom("callRecord")
    .where("liveVideoCheckId", "=", checkId)
    .where("endedAt", "is", null)
    .select(["id", "medium", "startedAt", "startedBy"])
    .executeTakeFirst(),
);

export const wasAnswered = bySystem(async (trx: Trx, checkId: string): Promise<boolean> => {
  const call = await trx
    .selectFrom("callRecord")
    .where("liveVideoCheckId", "=", checkId)
    // Only an answered call can end or fail. One that nobody took is missed, declined or cancelled.
    .where("outcome", "in", ["answered", "ended", "failed"])
    .select("id")
    .limit(1)
    .executeTakeFirst();
  return Boolean(call);
});

export const endCheckCalls = bySystem(
  async (trx: Trx, sellerId: string, by: string, checkId: string): Promise<void> => {
    const open = await openCall(trx, checkId);
    if (!open) return;
    const call = await findCall(trx, sellerId, open.id, true);
    await finishCall(trx, call, stopOutcome(call, by));
  },
);

export function mayJoin(check: Check): boolean {
  if (!check.acceptedAt || !check.scheduledAt) return false;
  const since = Date.now() - check.scheduledAt.getTime();
  return since >= -JOIN_BEFORE && since <= JOIN_AFTER;
}

/**
 * As with a visit, an accepted time that has come cannot be changed by the seller. A video call that
 * nobody answered is the exception once its time is over, or a missed call would block the seller.
 */
export async function hasBegun(trx: Trx, kind: Kind, check: Check): Promise<boolean> {
  if (!check.acceptedAt || !check.scheduledAt || check.scheduledAt.getTime() > Date.now()) return false;
  if (kind === "visit" || Date.now() <= check.scheduledAt.getTime() + JOIN_AFTER) return true;
  return wasAnswered(trx, check.id);
}
