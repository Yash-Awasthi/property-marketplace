import type { z } from "zod";
import { env } from "./env.ts";

export const limits = {
  waitMs: 8000,
  tries: 2,
  faultsToStop: 5,
  stopMinutes: 5,
};

export async function withinTime(run: (signal: AbortSignal) => Promise<unknown>): Promise<unknown> {
  const signal = AbortSignal.timeout(limits.waitMs);
  // An adapter that ignores the signal is left behind all the same.
  const late = new Promise<never>((_, refuse) => signal.addEventListener("abort", () => refuse(signal.reason)));
  return Promise.race([run(signal), late]);
}

/**
 * Asks one outside supplier. After several faults in a row it is left alone for a while. What it says in an
 * error is never logged, because it can hold what the person showed.
 */
export function guarded(label: string) {
  let faults = 0;
  let stoppedUntil = 0;
  return {
    reset() {
      faults = 0;
      stoppedUntil = 0;
    },
    /** Null when the supplier is down, slow or wrong. */
    ask: async <R>(
      shape: z.ZodType<R>,
      run: (signal: AbortSignal) => Promise<unknown>,
      tries = limits.tries,
    ): Promise<R | null> => {
      if (stoppedUntil > Date.now()) return null;
      let fault = "down";
      for (let turn = 0; turn < tries; turn++) {
        try {
          const read = shape.safeParse(await withinTime(run));
          if (read.success) {
            faults = 0;
            return read.data;
          }
          fault = "wrong";
          break;
        } catch (error) {
          fault = (error as Error)?.name === "TimeoutError" ? "slow" : "down";
        }
      }
      faults += 1;
      if (faults >= limits.faultsToStop) stoppedUntil = Date.now() + limits.stopMinutes * 60_000;
      console.warn(`${label}: ${fault}`);
      return null;
    },
  };
}

/** One kind of outside supplier: which adapter the environment names, and a pause after faults in a row. */
export function supplierSlot<T extends { name: string }>(slot: {
  label: string;
  variable: string;
  on: () => boolean;
  standIn: () => T;
  /** Adapters of suppliers with a contract. */
  adapters?: Partial<Record<string, () => T>>;
}) {
  const pick = (source: Record<string, string | undefined>): T | null => {
    const name = source[slot.variable] || null;
    if (!name) return null;
    if (name === "stand-in") {
      if (source.NODE_ENV === "production") throw new Error(`${slot.variable}: the stand-in is not for production`);
      return slot.standIn();
    }
    const adapter = slot.adapters?.[name];
    if (!adapter) throw new Error(`${slot.variable}: no adapter of this name`);
    return adapter();
  };
  let chosen = pick({ ...process.env, NODE_ENV: env.NODE_ENV });
  const guard = guarded(slot.label);

  return {
    pick,
    /** Null when the feature is off or no supplier is named. */
    get: () => (slot.on() ? chosen : null),
    /** For what must be ended also after the switch went off. */
    kept: () => chosen,
    use(next: T | null) {
      if (env.NODE_ENV === "production" && next?.name === "stand-in") throw new Error("Not for production");
      chosen = next;
      guard.reset();
    },
    ask: guard.ask,
  };
}
