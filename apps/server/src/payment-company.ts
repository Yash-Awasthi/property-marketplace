import { createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { same } from "./crypto.ts";
import { env } from "./env.ts";
import { razorpay } from "./payment-razorpay.ts";
import { switches } from "./settings.ts";

const WAIT_MS = 10_000;
const reference = z.string().min(1).max(100);
const amountPaise = z.int().positive();

const page = z.object({ reference, url: z.url({ protocol: /^https?$/ }) });
const payment = z.discriminatedUnion("state", [
  z.object({ state: z.literal("waiting") }),
  z.object({ state: z.literal("paid"), reference, amountPaise }),
  z.object({ state: z.literal("failed"), reference, amountPaise, reason: z.string().max(300).nullable() }),
]);
const refund = z.object({
  state: z.enum(["sent", "completed", "failed"]),
  reference: reference.nullable(),
  reason: z.string().max(300).nullable(),
});
const entry = z.object({
  kind: z.enum(["payment", "refund"]),
  reference,
  amountPaise,
  state: z.enum(["paid", "failed", "completed"]),
});
const notice = z.object({
  id: reference,
  type: z.enum(["payment.paid", "payment.failed", "refund.completed", "refund.failed"]),
  reference,
  ourId: z.uuid(),
  amountPaise,
});
export type Notice = z.infer<typeof notice>;
export type Entry = z.infer<typeof entry>;

export interface PageAsk {
  /** The same id asks for the same payment, also when it is sent twice. */
  ourId: string;
  amountPaise: number;
  returnTo: string;
  language: "en" | "hi";
}
export interface RefundAsk {
  ourId: string;
  /** New for each try, so that a second try is not taken for the first. */
  key: string;
  paymentReference: string;
  amountPaise: number;
}

/** Everything a payment company does for us. What it answers is checked here before anything uses it. */
export interface PaymentCompany {
  name: string;
  open(ask: PageAsk, signal: AbortSignal): Promise<unknown>;
  payment(orderReference: string, signal: AbortSignal): Promise<unknown>;
  refund(ask: RefundAsk, signal: AbortSignal): Promise<unknown>;
  refundState(ourId: string, signal: AbortSignal): Promise<unknown>;
  /** All payments and refunds that ended on one day, Indian time. */
  day(day: string, signal: AbortSignal): Promise<unknown>;
  /** The message as we use it, null when the signature on the bytes is wrong, undefined when it is not for us. */
  notice(raw: Buffer, headers: Record<string, unknown>): unknown;
}

/** The signature is on the bytes that arrived. The same JSON written anew can differ from them. */
export function signedNotice(raw: Buffer, headers: Record<string, unknown>): unknown {
  if (!env.PAYMENT_SECRET) return null;
  const expected = createHmac("sha256", env.PAYMENT_SECRET).update(raw).digest();
  const given = Buffer.from(String((headers["x-signature"] as string | undefined) ?? ""), "hex");
  if (!same(expected, given)) return null;
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    return {};
  }
}

/** For tests and development. Every payment waits until a message says otherwise. */
export function standIn(script: Partial<PaymentCompany> = {}): PaymentCompany {
  return {
    name: "stand-in",
    open: async ({ ourId, returnTo }) => ({ reference: `order-${ourId}`, url: returnTo }),
    payment: async () => ({ state: "waiting" }),
    refund: async () => ({ state: "sent", reference: `refund-${randomUUID()}`, reason: null }),
    refundState: async () => ({ state: "sent", reference: null, reason: null }),
    day: async () => [],
    notice: signedNotice,
    ...script,
  };
}

const ADAPTERS: Partial<Record<string, () => PaymentCompany>> = {
  razorpay: () => {
    const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret, PAYMENT_SECRET: noticeSecret } = env;
    if (!id || !secret || !noticeSecret) {
      throw new Error("Razorpay needs RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and PAYMENT_SECRET");
    }
    return razorpay({ id, secret, noticeSecret });
  },
};

export function pickCompany(
  source: { NODE_ENV: string; PAYMENT_COMPANY?: string; TAX_NUMBER?: string },
  on: boolean,
): PaymentCompany | null {
  const name = source.PAYMENT_COMPANY;
  const production = source.NODE_ENV === "production";
  if (production && name === "stand-in") throw new Error("PAYMENT_COMPANY: the stand-in is not for production");
  if (production && on && !(name && source.TAX_NUMBER)) {
    throw new Error("Payments need PAYMENT_COMPANY and TAX_NUMBER. Set payments=off.");
  }
  if (!name) return null;
  if (name === "stand-in") return standIn();
  if (!ADAPTERS[name]) throw new Error("PAYMENT_COMPANY: no adapter of this name");
  return ADAPTERS[name]!();
}

let chosen = pickCompany(env, switches.payments);
/** Stays when the switch is off, because refunds must go on. */
export const company = () => chosen;
export function useCompany(next: PaymentCompany | null) {
  chosen = next;
}

/** Null when the company is down, slow or wrong. Its own words are not logged. */
async function ask<T>(shape: z.ZodType<T>, run: (signal: AbortSignal) => Promise<unknown>): Promise<T | null> {
  const signal = AbortSignal.timeout(WAIT_MS);
  const late = new Promise<never>((_, refuse) => signal.addEventListener("abort", () => refuse(signal.reason)));
  try {
    const read = shape.safeParse(await Promise.race([run(signal), late]));
    if (read.success) return read.data;
    console.warn("payment company: wrong answer");
  } catch {
    console.warn("payment company: no answer");
  }
  return null;
}

export const openPage = (by: PaymentCompany, what: PageAsk) => ask(page, (signal) => by.open(what, signal));
export const paymentState = (by: PaymentCompany, order: string) => ask(payment, (signal) => by.payment(order, signal));
export const sendRefund = (by: PaymentCompany, what: RefundAsk) => ask(refund, (signal) => by.refund(what, signal));
export const refundState = (by: PaymentCompany, id: string) => ask(refund, (signal) => by.refundState(id, signal));
export const dayList = (by: PaymentCompany, day: string) => ask(z.array(entry), (signal) => by.day(day, signal));

/** Null for a message that is not from the company, "other" for one that changes nothing. */
export function readNotice(raw: Buffer, headers: Record<string, unknown>): Notice | "other" | null {
  const body = chosen ? chosen.notice(raw, headers) : signedNotice(raw, headers);
  if (body === undefined) return "other";
  return body === null ? null : notice.parse(body);
}
