/**
 * Calls to ordinary phones. The supplier rings both people from a number it lends for this call, so neither
 * sees the other's number. Our answers and logs hold no number at all. Nothing is recorded.
 */
import { z } from "zod";
import { asSystem } from "./acting.ts";
import { decrypt } from "./crypto.ts";
import { asAccount, type Db, now, sql } from "./db.ts";
import { findCall, finishCall, mayGoOn, stopOutcome } from "./modules/calls.ts";
import { settings, switches } from "./settings.ts";
import { supplierSlot } from "./supplier.ts";

export interface PhoneSupplier {
  name: string;
  /** Rings the caller, then the other. The same id asks for the same call. It must not record. */
  connect(
    ask: { ourId: string; caller: string; other: string; mostSeconds: number },
    signal: AbortSignal,
  ): Promise<unknown>;
  state(reference: string, signal: AbortSignal): Promise<unknown>;
  /** Ends the call and takes the number back. Also right for a call that is over. */
  end(reference: string, signal: AbortSignal): Promise<unknown>;
  /** The call that a message is about, or null when it is not from the supplier. */
  notice(raw: Buffer, headers: Record<string, unknown>): string | null;
}

const connected = z.object({ reference: z.string().min(1).max(100) });
const stateShape = z.object({
  state: z.enum(["ringing", "talking", "ended", "failed"]),
  seconds: z.int().min(0).max(86_400).nullable(),
});
const endedShape = z.object({ ended: z.literal(true) });

export const phones = supplierSlot<PhoneSupplier>({
  label: "phone call supplier",
  variable: "PHONE_CALL_SUPPLIER",
  on: () => switches.phoneCalls,
  standIn: () => ({
    name: "stand-in",
    connect: async ({ ourId }) => ({ reference: `call-${ourId}` }),
    state: async () => ({ state: "ringing", seconds: null }),
    end: async () => ({ ended: true }),
    notice: () => null,
  }),
});

/** Asks the supplier to ring both. Only the worker can do it: the web server may not read a number. */
async function connectPhones(db: Db, id: string, callerId: string, otherId: string): Promise<void> {
  const by = phones.get();
  const people = await db
    .selectFrom("account")
    .where("id", "in", [callerId, otherId])
    .select(["id", "phoneEncrypted"])
    .execute();
  const numberOf = (person: string) => {
    const sealed = people.find((one) => one.id === person)?.phoneEncrypted;
    return sealed ? decrypt(sealed) : null;
  };
  const [caller, other] = [numberOf(callerId), numberOf(otherId)];
  const { mostSeconds } = settings.phoneCalls;
  // The answer may be lost although the phones ring. Asked again with the same id, the supplier names that call.
  const made =
    by && caller && other
      ? await phones.ask(connected, (signal) => by.connect({ ourId: id, caller, other, mostSeconds }, signal), 2)
      : null;
  if (!made) return over(db, id, "failed", null);
  await db
    .updateTable("phoneCall")
    .set({ supplierId: made.reference, state: "ringing" })
    .where("callId", "=", id)
    .execute();
}

/** Ends our record. The number goes back in `watchPhoneCalls`, which also tries again when the supplier is down. */
async function over(db: Db, id: string, state: "ended" | "failed", seconds: number | null) {
  const row = await asSystem(() =>
    db
      .updateTable("phoneCall")
      .set({ state, seconds })
      .where("callId", "=", id)
      .returning("supplierId")
      .executeTakeFirst(),
  );
  if (!row) return;
  const { startedBy } = await asSystem(() =>
    db.selectFrom("callRecord").where("id", "=", id).select("startedBy").executeTakeFirstOrThrow(),
  );
  await asAccount(db, startedBy, async (trx) => {
    const call = await findCall(trx, startedBy, id, true);
    if (call.endedAt) return;
    await finishCall(trx, call, state === "failed" ? "failed" : call.outcome === "ringing" ? "missed" : "ended");
  });
}

/** Asks how one call stands, and writes it down. */
async function look(db: Db, row: { callId: string; supplierId: string; startedBy: string }) {
  const by = phones.get();
  const answer = by && (await phones.ask(stateShape, (signal) => by.state(row.supplierId, signal), 1));
  if (!answer) return;
  if (answer.state === "ended" || answer.state === "failed") return over(db, row.callId, answer.state, answer.seconds);
  await asSystem(() =>
    db.updateTable("phoneCall").set({ state: answer.state }).where("callId", "=", row.callId).execute(),
  );
  if (answer.state === "talking") {
    await asAccount(db, row.startedBy, (trx) =>
      trx
        .updateTable("callRecord")
        .set({ outcome: "answered", lastSignAt: now })
        .where("id", "=", row.callId)
        .where("outcome", "=", "ringing")
        .where("endedAt", "is", null)
        .execute(),
    );
  }
}

/**
 * Every few seconds: a new call is given to the supplier, a block or a withdrawn permission ends a call that is going on, a call that is too long
 * ends, and each lent number goes back.
 */
export async function watchPhoneCalls(db: Db): Promise<void> {
  const rows = await asSystem(() =>
    db
      .selectFrom("phoneCall")
      .innerJoin("callRecord", "callRecord.id", "phoneCall.callId")
      .where("phoneCall.numberReturnedAt", "is", null)
      .select([
        "phoneCall.callId",
        "phoneCall.supplierId",
        "callRecord.startedBy",
        "callRecord.endedAt",
        sql<boolean>`number_ends_at <= now()`.as("late"),
      ])
      .orderBy("phoneCall.createdAt")
      .limit(100)
      .execute(),
  );
  const failures: unknown[] = [];
  const watch = async (row: (typeof rows)[number]) => {
    const { callId, supplierId } = row;
    if (!row.endedAt) {
      const people = await asAccount(db, row.startedBy, async (trx) => {
        const call = await findCall(trx, row.startedBy, callId, true);
        if (call.endedAt) return null;
        if (!row.late && (await mayGoOn(trx, call))) return call.people;
        await finishCall(trx, call, stopOutcome(call, null));
        return null;
      });
      if (people && !supplierId) {
        return connectPhones(db, callId, row.startedBy, people.find((id) => id !== row.startedBy)!);
      }
      if (people && supplierId) return look(db, { callId, supplierId, startedBy: row.startedBy });
    }
    // The supplier never took it, so there is no number to give back.
    if (!supplierId) return returned(db, callId);
    const by = phones.kept();
    if (by && (await phones.ask(endedShape, (signal) => by.end(supplierId, signal), 1))) await returned(db, callId);
  };
  for (const row of rows) await watch(row).catch((error) => failures.push(error));
  if (failures.length) throw new AggregateError(failures, `${failures.length} phone calls could not be looked at`);
}

const returned = (db: Db, callId: string) =>
  asSystem(() =>
    db
      .updateTable("phoneCall")
      .set({ numberReturnedAt: now, state: sql<string>`case when state = 'failed' then state else 'ended' end` })
      .where("callId", "=", callId)
      .execute(),
  );

/** A message of the supplier only says that there is news. The answer itself is asked for. */
export async function phoneNews(db: Db, raw: Buffer, headers: Record<string, unknown>): Promise<void> {
  const reference = phones.get()?.notice(raw, headers);
  if (!reference) return;
  const row = await asSystem(() =>
    db
      .selectFrom("phoneCall")
      .innerJoin("callRecord", "callRecord.id", "phoneCall.callId")
      .where("supplierId", "=", reference)
      .where("numberReturnedAt", "is", null)
      .select(["callId", "startedBy"])
      .executeTakeFirst(),
  );
  if (row) await look(db, { ...row, supplierId: reference });
}
