import { createHmac } from "node:crypto";
import * as fc from "fast-check";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { env } from "../../src/env.ts";
import {
  company,
  dayList,
  openPage,
  type PaymentCompany,
  paymentState,
  pickCompany,
  readNotice,
  refundState,
  sendRefund,
  signedNotice,
  standIn,
  useCompany,
} from "../../src/payment-company.ts";

const ID = "00000000-0000-4000-8000-000000000001";
const PAGE = { ourId: ID, amountPaise: 100, returnTo: "https://here.example/back", language: "en" } as const;
const REFUND = { ourId: ID, key: "k", paymentReference: "pay_1", amountPaise: 100 };

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  useCompany(null);
});

const says = (answer: unknown): PaymentCompany => {
  const given = async () => answer;
  return standIn({ open: given, payment: given, refund: given, refundState: given, day: given });
};

test("only answers of the right shape are used, whatever the company sends", async () => {
  const wrong = [
    null,
    "paid",
    {},
    { state: "paid" },
    { state: "paid", reference: "", amountPaise: 100 },
    { state: "paid", reference: "p", amountPaise: 0 },
    { state: "paid", reference: "p", amountPaise: -100 },
    { state: "paid", reference: "p", amountPaise: 99.5 },
    { state: "paid", reference: "p", amountPaise: "100" },
    { state: "paid", reference: "p".repeat(101), amountPaise: 100 },
    { state: "PAID", reference: "p", amountPaise: 100 },
  ];
  for (const answer of wrong) expect(await paymentState(says(answer), "order"), JSON.stringify(answer)).toBeNull();
  const paid = { state: "paid", reference: "p", amountPaise: 100 };
  // What we do not know is left out and not passed on.
  expect(await paymentState(says({ ...paid, card: "4111" }), "order")).toEqual(paid);
  expect(await paymentState(says({ state: "waiting" }), "order")).toEqual({ state: "waiting" });
});

test("a buyer is only ever led to a web address", async () => {
  for (const url of ["javascript:alert(1)", "data:text/html,x", "file:///c:/x", "pay.example", ""])
    expect(await openPage(says({ reference: "o", url }), PAGE), url).toBeNull();
  expect(await openPage(says({ reference: "o", url: "https://pay.example/1" }), PAGE)).toEqual({
    reference: "o",
    url: "https://pay.example/1",
  });
});

test("one wrong line spoils the list of a day, so that no gap goes unseen", async () => {
  const line = { kind: "payment", reference: "p", amountPaise: 100, state: "paid" };
  expect(await dayList(says([line, line]), "2026-01-15")).toHaveLength(2);
  expect(await dayList(says([line, { ...line, amountPaise: 0 }]), "2026-01-15")).toBeNull();
  expect(await dayList(says({ items: [line] }), "2026-01-15")).toBeNull();
});

test("a company that fails or never answers is no answer, and its words are not logged", async () => {
  const broken = standIn({ payment: async () => Promise.reject(new Error("secret card 4111")) });
  expect(await paymentState(broken, "order")).toBeNull();
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("4111");

  const gone = new AbortController();
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(gone.signal);
  const silent = standIn({ refund: () => new Promise(() => {}) });
  const asked = sendRefund(silent, REFUND);
  gone.abort(new Error("late"));
  expect(await asked).toBeNull();
});

test("the stand-in never says that money moved", async () => {
  const by = standIn();
  expect(await openPage(by, PAGE)).toEqual({ reference: `order-${ID}`, url: PAGE.returnTo });
  expect(await paymentState(by, "order")).toEqual({ state: "waiting" });
  expect(await sendRefund(by, REFUND)).toMatchObject({ state: "sent", reason: null });
  expect(await refundState(by, ID)).toEqual({ state: "sent", reference: null, reason: null });
  expect(await dayList(by, "2026-01-15")).toEqual([]);
});

test("the real site does not start with a stand-in, nor take payments without a company and a tax number", () => {
  const production = { NODE_ENV: "production" };
  expect(() => pickCompany({ ...production, PAYMENT_COMPANY: "stand-in" }, false)).toThrow("not for production");
  expect(() => pickCompany(production, true)).toThrow("Payments need");
  expect(() => pickCompany({ ...production, TAX_NUMBER: "22AAAAA0000A1Z5" }, true)).toThrow("Payments need");
  expect(() => pickCompany({ ...production, PAYMENT_COMPANY: "razorpay" }, true)).toThrow("Payments need");
  expect(pickCompany(production, false)).toBeNull();
});

test("a company nobody has written, or one without its keys, is refused by name", () => {
  const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = env;
  expect(() => pickCompany({ NODE_ENV: "test", PAYMENT_COMPANY: "nobody" }, false)).toThrow("no adapter");
  try {
    Object.assign(env, { RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined });
    expect(() => pickCompany({ NODE_ENV: "test", PAYMENT_COMPANY: "razorpay" }, false)).toThrow("RAZORPAY_KEY_ID");
    Object.assign(env, { RAZORPAY_KEY_ID: "id", RAZORPAY_KEY_SECRET: "words" });
    expect(pickCompany({ NODE_ENV: "test", PAYMENT_COMPANY: "razorpay" }, false)!.name).toBe("razorpay");
  } finally {
    Object.assign(env, { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET });
  }
});

const sign = (raw: Buffer) => createHmac("sha256", env.PAYMENT_SECRET!).update(raw).digest("hex");

test("a message counts only with the signature of exactly these bytes", async () => {
  const raw = Buffer.from('{"id":"m1"}');
  expect(signedNotice(raw, { "x-signature": sign(raw) })).toEqual({ id: "m1" });
  for (const given of [undefined, "", "00", sign(raw).slice(2), `${sign(raw)}00`, "zz".repeat(32)])
    expect(signedNotice(raw, { "x-signature": given }), String(given)).toBeNull();
  await fc.assert(
    fc.property(fc.uint8Array({ minLength: 1, maxLength: 80 }), fc.nat(), (bytes, at) => {
      const good = Buffer.from(bytes);
      const bad = Buffer.from(good);
      bad[at % bad.length]! ^= 1;
      expect(signedNotice(bad, { "x-signature": sign(good) })).toBeNull();
    }),
  );
});

test("a signed message that is no JSON is not taken for a payment", () => {
  const raw = Buffer.from("not json");
  expect(signedNotice(raw, { "x-signature": sign(raw) })).toEqual({});
  expect(() => readNotice(raw, { "x-signature": sign(raw) })).toThrow();
});

test("what a message says goes through the company in use", () => {
  const notice = { id: "m1", type: "payment.paid", reference: "p", ourId: ID, amountPaise: 100 };
  useCompany(standIn({ notice: () => ({ ...notice, more: "x" }) }));
  expect(company()?.name).toBe("stand-in");
  expect(readNotice(Buffer.alloc(0), {})).toEqual(notice);
  useCompany(standIn({ notice: () => undefined }));
  expect(readNotice(Buffer.alloc(0), {})).toBe("other");
  useCompany(standIn({ notice: () => null }));
  expect(readNotice(Buffer.alloc(0), {})).toBeNull();
  useCompany(standIn({ notice: () => ({ ...notice, amountPaise: -1 }) }));
  expect(() => readNotice(Buffer.alloc(0), {})).toThrow();
});
