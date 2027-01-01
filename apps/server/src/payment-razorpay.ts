import { createHmac } from "node:crypto";
import { z } from "zod";
import { same } from "./crypto.ts";
import type { PaymentCompany } from "./payment-company.ts";

export interface RazorpayKeys {
  id: string;
  secret: string;
  /** Signs what they send us. It is not the secret of the key. */
  noticeSecret: string;
  url?: string;
}

const link = z.object({
  id: z.string(),
  status: z.enum(["created", "partially_paid", "expired", "cancelled", "paid"]),
  amount: z.number(),
  short_url: z.string(),
  reference_id: z.string().nullish(),
  payments: z.array(z.object({ payment_id: z.string(), amount: z.number() })).nullish(),
});
const refund = z.object({
  id: z.string(),
  amount: z.number(),
  status: z.enum(["pending", "processed", "failed"]),
  notes: z.unknown(),
});
const payment = z.object({ id: z.string(), amount: z.number(), status: z.string() });
const listOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

const PAGE = 100;
/** So many pages of their lists are read at most. */
const PAGES = 50;
const REFUND = { pending: "sent", processed: "completed", failed: "failed" } as const;
const ourIdOf = (notes: unknown) => (notes as { ourId?: unknown } | null)?.ourId;
/** A link or refund made by hand on their website has no number of ours. */
const isOurs = (ourId: unknown) => z.uuid().safeParse(ourId).success;
const refundOf = (one: z.infer<typeof refund>) => ({ state: REFUND[one.status], reference: one.id, reason: null });

/** Payments over their payment links, so no card or bank number ever comes to us. */
export function razorpay({
  id,
  secret,
  noticeSecret,
  url = "https://api.razorpay.com/v1",
}: RazorpayKeys): PaymentCompany {
  const authorization = `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;
  const call = async (path: string, signal: AbortSignal, body?: object, headers: Record<string, string> = {}) => {
    const reply = await fetch(`${url}${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization, ...(body && { "content-type": "application/json" }), ...headers },
      signal,
      ...(body && { body: JSON.stringify(body) }),
    });
    if (!reply.ok) throw new Error(`razorpay ${reply.status}`);
    return reply.json();
  };
  async function* all<T extends z.ZodType>(path: string, query: string, item: T, signal: AbortSignal) {
    for (let page = 0; page < PAGES; page++) {
      const { items } = listOf(item).parse(await call(`${path}?${query}count=${PAGE}&skip=${page * PAGE}`, signal));
      yield* items as z.infer<T>[];
      if (items.length < PAGE) return;
    }
    throw new Error("razorpay: the list is too long");
  }
  /** Their links for one of our payments. A second one is made only when the first can no longer be paid. */
  const linksOf = async (ourId: string, signal: AbortSignal) => {
    const found: z.infer<typeof link>[] = [];
    for (let at = 1; at <= 9; at++) {
      const name = at === 1 ? ourId : `${ourId}-${at}`;
      const { payment_links: links } = z
        .object({ payment_links: z.array(link) })
        .parse(await call(`/payment_links?reference_id=${name}`, signal));
      const mine = links.filter((one) => one.reference_id === name);
      if (!mine.length) return { found, next: name };
      found.push(...mine);
    }
    throw new Error("razorpay: too many links for one payment");
  };

  return {
    name: "razorpay",
    open: async ({ ourId, amountPaise, returnTo }, signal) => {
      const { found, next } = await linksOf(ourId, signal);
      const open = found.find(
        (one) => one.amount === amountPaise && (one.status === "created" || one.status === "paid"),
      );
      const chosen =
        open ??
        link.parse(
          await call("/payment_links", signal, {
            amount: amountPaise,
            currency: "INR",
            accept_partial: false,
            reference_id: next,
            // A person pays soon or asks for a new page.
            expire_by: Math.floor(Date.now() / 1000) + 2 * 86_400,
            // Their messages would go out beside ours.
            notify: { sms: false, email: false },
            reminder_enable: false,
            notes: { ourId },
            callback_url: returnTo,
            callback_method: "get",
          }),
        );
      return { reference: chosen.id, url: chosen.short_url };
    },
    payment: async (order, signal) => {
      const one = link.parse(await call(`/payment_links/${encodeURIComponent(order)}`, signal));
      const [paid] = one.payments ?? [];
      if (one.status === "paid" && paid) return { state: "paid", reference: paid.payment_id, amountPaise: paid.amount };
      if (one.status === "expired" || one.status === "cancelled") {
        return { state: "failed", reference: one.id, amountPaise: one.amount, reason: one.status };
      }
      return { state: "waiting" };
    },
    refund: async ({ ourId, key, paymentReference, amountPaise }, signal) =>
      refundOf(
        refund.parse(
          await call(
            `/payments/${encodeURIComponent(paymentReference)}/refund`,
            signal,
            { amount: amountPaise, speed: "normal", receipt: key, notes: { ourId } },
            { "x-refund-idempotency": key },
          ),
        ),
      ),
    refundState: async (ourId, signal) => {
      // Newest first, and the newest try is the one that is asked about.
      for await (const one of all("/refunds", "", refund, signal))
        if (ourIdOf(one.notes) === ourId) return refundOf(one);
      return { state: "sent", reference: null, reason: null };
    },
    day: async (day, signal) => {
      const from = Date.parse(`${day}T00:00:00+05:30`) / 1000;
      const query = `from=${from}&to=${from + 86_399}&`;
      const list = [];
      for await (const one of all("/payments", query, payment, signal)) {
        const state =
          one.status === "captured" || one.status === "refunded" ? "paid" : one.status === "failed" ? "failed" : null;
        if (state) list.push({ kind: "payment", reference: one.id, amountPaise: one.amount, state });
      }
      for await (const one of all("/refunds", query, refund, signal)) {
        if (one.status !== "pending") {
          list.push({ kind: "refund", reference: one.id, amountPaise: one.amount, state: REFUND[one.status] });
        }
      }
      return list;
    },
    notice: (raw, headers) => {
      const expected = createHmac("sha256", noticeSecret).update(raw).digest();
      if (!same(expected, Buffer.from(String((headers["x-razorpay-signature"] as string | undefined) ?? ""), "hex")))
        return null;
      const body = JSON.parse(raw.toString("utf8"));
      const eventId = headers["x-razorpay-event-id"];
      const at = body.payload ?? {};
      const ourId = String(at.payment_link?.entity?.reference_id ?? "").slice(0, 36);
      if (body.event === "payment_link.paid" && isOurs(ourId)) {
        return {
          id: eventId,
          type: "payment.paid",
          reference: at.payment?.entity?.id,
          ourId,
          amountPaise: at.payment?.entity?.amount,
        };
      }
      const one = at.refund?.entity;
      if ((body.event === "refund.processed" || body.event === "refund.failed") && isOurs(ourIdOf(one?.notes))) {
        return {
          id: eventId,
          type: body.event === "refund.processed" ? "refund.completed" : "refund.failed",
          reference: one.id,
          ourId: ourIdOf(one.notes),
          amountPaise: one.amount,
        };
      }
      // Their other messages are taken and change nothing, or they would be sent again for a day.
      return undefined;
    },
  };
}
