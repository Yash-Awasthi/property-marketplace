import { randomInt, randomUUID } from "node:crypto";
import { z } from "zod";
import { env } from "./env.ts";
import { plain, soundKey } from "./names.ts";
import { switches } from "./settings.ts";

export const limits = {
  /** Of 100 passes without a person, how many a person looks at afterwards. */
  sample: 5,
  waitMs: 8000,
  tries: 2,
  faultsToStop: 5,
  stopMinutes: 5,
  refusalDays: 90,
  /** How long we go on asking for an answer. */
  askHours: 24,
  startsPerDay: 3,
};

/**
 * The words a person agrees to before the supplier checks their card. A lawyer must give them. Raise the
 * version with every change; production refuses the supplier while `placeholder` is true.
 */
export const CONSENT = {
  version: "0-placeholder",
  placeholder: true,
  en: "[Placeholder. A lawyer must write what a person agrees to before an identity company checks their card.]",
  hi: "[अस्थायी पाठ। पहचान कंपनी से कार्ड की जाँच से पहले व्यक्ति किस बात पर सहमति देता है, यह वकील को लिखना है।]",
};

/** An identity number must never be kept, also when a supplier sends one as its reference. */
const reference = z
  .string()
  .min(1)
  .max(100)
  .refine((text) => !/^(\d[\s-]?){12,}$|^[A-Z]{5}\d{4}[A-Z]$/i.test(text.trim()));

export const startedShape = z.object({ reference, url: z.url({ protocol: /^https$/ }).nullable() });

/** Everything else a supplier sends is dropped here. The name is compared and not kept. */
export const answerShape = z.discriminatedUnion("state", [
  z.object({ state: z.literal("waiting") }),
  z.object({
    state: z.literal("done"),
    result: z.enum(["passed", "failed"]),
    level: z.enum(["clear", "unclear", "risky"]).optional(),
    name: z.string().max(200).nullable(),
    /** The same for the same person, and says nothing about them. */
    reference,
  }),
]);
export type SupplierAnswer = Extract<z.infer<typeof answerShape>, { state: "done" }>;

export interface IdentitySupplier {
  name: string;
  start(
    ask: { returnTo: string; language: "en" | "hi"; consentVersion: string },
    signal: AbortSignal,
  ): Promise<unknown>;
  status(reference: string, signal: AbortSignal): Promise<unknown>;
  /** The reference a message of the supplier is about, or null when it is not from the supplier. */
  callback(headers: Record<string, unknown>, body: unknown): string | null;
}

/** For tests and development. It knows no name, so by itself it passes nobody. */
export function standIn(script: Partial<IdentitySupplier> = {}): IdentitySupplier {
  return {
    name: "stand-in",
    start: async () => ({ reference: `stand-in-${randomUUID()}`, url: null }),
    status: async (session) => ({ state: "done", result: "passed", name: null, reference: `person-${session}` }),
    callback: (_headers, body) => (body as { reference?: string } | null)?.reference ?? null,
    ...script,
  };
}

/** Adapters of suppliers with a contract. There are none yet. */
const ADAPTERS: Partial<Record<string, () => IdentitySupplier>> = {};

export function pickSupplier(
  source: { NODE_ENV: string; IDENTITY_SUPPLIER?: string },
  on: boolean,
  consent: { placeholder: boolean } = CONSENT,
): IdentitySupplier | null {
  const name = source.IDENTITY_SUPPLIER || null;
  const production = source.NODE_ENV === "production";
  if (production && name === "stand-in") throw new Error("IDENTITY_SUPPLIER: the stand-in is not for production");
  if (production && on && consent.placeholder) {
    throw new Error("The identity supplier needs the consent text of a lawyer. Set identitySupplier=off.");
  }
  if (name && name !== "stand-in" && !ADAPTERS[name]) throw new Error("IDENTITY_SUPPLIER: no adapter of this name");
  if (!name) return null;
  return name === "stand-in" ? standIn() : ADAPTERS[name]!();
}

let chosen = pickSupplier(
  { NODE_ENV: env.NODE_ENV, IDENTITY_SUPPLIER: process.env.IDENTITY_SUPPLIER },
  switches.identitySupplier,
);
let faults = 0;
let stoppedUntil = 0;

/** Null when everything goes to people. */
export const supplier = () => (switches.identitySupplier ? chosen : null);

export function useSupplier(next: IdentitySupplier | null) {
  if (env.NODE_ENV === "production" && next?.name === "stand-in") throw new Error("Not for production");
  chosen = next;
  faults = 0;
  stoppedUntil = 0;
}

type Fault = "slow" | "down" | "wrong";

export async function withinTime(run: (signal: AbortSignal) => Promise<unknown>): Promise<unknown> {
  const signal = AbortSignal.timeout(limits.waitMs);
  // An adapter that ignores the signal is left behind all the same.
  const late = new Promise<never>((_, refuse) => signal.addEventListener("abort", () => refuse(signal.reason)));
  return Promise.race([run(signal), late]);
}

/**
 * Null when the supplier is down, slow or wrong. After several faults in a row it is left alone for a
 * while. Its own error messages are never logged, because they can hold what the person showed.
 */
export async function ask<T>(
  shape: z.ZodType<T>,
  run: (signal: AbortSignal) => Promise<unknown>,
  tries = limits.tries,
): Promise<T | null> {
  if (stoppedUntil > Date.now()) return null;
  let fault: Fault = "down";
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
  console.warn(`identity supplier: ${fault}`);
  return null;
}

export const sampleThis = () => randomInt(100) < limits.sample;

const TITLES = /^(mr|mrs|ms|dr|shri|sri|smt|श्री|श्रीमती|डॉ|कु)$/;
const HINDI = /[\u0900-\u097f]/;

/** One word of a name, with the common ways of spelling it in English letters made equal. */
function fold(word: string): string {
  if (HINDI.test(word)) return word;
  return word
    .normalize("NFD")
    .replace(/[^a-z]/g, "")
    .replace(/ph/g, "f")
    .replace(/w/g, "v")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/([bdgkst])h/g, "$1")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/y$/, "i");
}

const wordsOf = (name: string) =>
  plain(name)
    .toLowerCase()
    .replace(/सिंह/g, "singh")
    .split(/[\s.,\-()'’]+/)
    .filter((word) => word && !TITLES.test(word));

const endsInVowel = (word: string) =>
  HINDI.test(word) ? /[\u093e-\u094c\u0905-\u0914]$/.test(word) : /[aeiouy]h?$/.test(word);

/** How near two words are: 2 the same, 1 perhaps, 0 not. */
function alike(a: string, b: string): number {
  if (fold(a) === fold(b)) return 2;
  const sound = soundKey(a);
  if (sound !== soundKey(b) || !sound) return 0;
  if (HINDI.test(a) === HINDI.test(b)) return 1;
  // Vowels cannot be compared across the two scripts, only whether the word ends in one.
  return sound.length > 1 && endsInVowel(a) === endsInVowel(b) ? 2 : 1;
}

const isInitial = (short: string, long: string) =>
  !HINDI.test(short + long) && short.length === 1 && long.startsWith(short);

export type NameMatch = "same" | "unclear" | "far";

export function compareNames(account: string, seen: string): NameMatch {
  const a = wordsOf(account);
  const b = wordsOf(seen);
  if (!a.length || !b.length) return "unclear";
  // "Shankarnagar" and "Shankar Nagar".
  if ((a.length === 1) !== (b.length === 1) && alike(a.join(""), b.join("")) === 2) return "same";
  const left = [...b];
  let full = 0;
  let near = 0;
  let initials = 0;
  const open: string[] = [];
  const take = (word: string, fits: (other: string) => boolean) => {
    const at = left.findIndex(fits);
    if (at >= 0) left.splice(at, 1);
    else open.push(word);
    return at >= 0;
  };
  for (const word of a) if (take(word, (other) => word.length > 1 && alike(word, other) === 2)) full++;
  for (const word of open.splice(0)) {
    if (take(word, (other) => isInitial(word, other) || isInitial(other, word))) initials++;
  }
  for (const word of open.splice(0)) if (take(word, (other) => alike(word, other) > 0)) near++;
  if (!open.length && !left.length && !near && full > 0) return "same";
  return full + near + initials > 0 ? "unclear" : "far";
}

export type Level = "clear" | "unclear" | "risky";

/** `risks` are what is known here about the account. The reasons are codes for the reviewer. */
export function levelOf(answer: SupplierAnswer, accountName: string, risks: string[]): { level: Level; why: string[] } {
  const name = answer.name ? compareNames(accountName, answer.name) : null;
  const risky = [
    ...risks,
    ...(name === "far" ? ["name_far"] : []),
    ...(answer.level === "risky" ? ["supplier_risky"] : []),
  ];
  const unclear = [
    ...(name === null ? ["name_missing"] : name === "unclear" ? ["name_unclear"] : []),
    ...(answer.result === "failed" ? ["supplier_refused"] : []),
    ...(answer.level === "unclear" ? ["supplier_unsure"] : []),
  ];
  const level = risky.length ? "risky" : unclear.length ? "unclear" : "clear";
  return { level, why: [...risky, ...unclear] };
}
