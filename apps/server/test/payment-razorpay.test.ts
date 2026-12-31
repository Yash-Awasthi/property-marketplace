import { createHmac, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import {
  dayList,
  openPage,
  paymentState,
  readNotice,
  refundState,
  sendRefund,
  useCompany,
} from "../src/payment-company.ts";
import { razorpay } from "../src/payment-razorpay.ts";

/** Answers as their documentation says they do. The real service is tried with test keys before launch. */
let server: Server;
let by: ReturnType<typeof razorpay>;
let links: Record<string, unknown>[] = [];
let refunds: Record<string, unknown>[] = [];
/** As if their search also gave links that only look alike. */
let loose = false;
let seen: { method: string; url: string; body: Record<string, unknown>; headers: Record<string, unknown> }[] = [];

beforeAll(async () => {
  server = createServer(async (request, reply) => {
    let text = "";
    for await (const part of request) text += part;
    const body = text ? JSON.parse(text) : {};
    seen.push({ method: request.method!, url: request.url!, body, headers: request.headers });
    const send = (json: unknown, status = 200) =>
      reply.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
    const url = new URL(request.url!, "http://x");
    if (url.pathname.startsWith("/given-back/")) {
      const list = url.pathname.endsWith("/payments") ? [{ id: "pay_4", amount: 300, status: "refunded" }] : [];
      return send({ items: list });
    }
    if (request.headers.authorization !== `Basic ${Buffer.from("rzp_test:secret").toString("base64")}`)
      return send({}, 401);
    if (request.method === "POST" && url.pathname === "/payment_links") {
      const made = {
        ...body,
        id: `plink_${links.length + 1}`,
        status: "created",
        short_url: "https://rzp.io/i/x",
        payments: null,
      };
      links.push(made);
      return send(made);
    }
    if (url.pathname === "/payment_links") {
      return send({
        payment_links: links.filter((one) => loose || one.reference_id === url.searchParams.get("reference_id")),
      });
    }
    if (url.pathname.startsWith("/payment_links/"))
      return send(links.find((one) => url.pathname.endsWith(String(one.id))));
    if (url.pathname.endsWith("/refund")) {
      const made = { id: `rfnd_${refunds.length + 1}`, amount: body.amount, status: "pending", notes: body.notes };
      refunds.unshift(made);
      return send(made);
    }
    const skip = Number(url.searchParams.get("skip"));
    if (url.pathname === "/refunds") return send({ items: refunds.slice(skip, skip + 100) });
    if (url.pathname === "/payments") {
      return send({
        items: [
          { id: "pay_1", amount: 19_900, status: "captured" },
          { id: "pay_2", amount: 100, status: "failed" },
          { id: "pay_3", amount: 100, status: "created" },
        ],
      });
    }
    return send({}, 404);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  by = razorpay({
    id: "rzp_test",
    secret: "secret",
    noticeSecret: "whsec",
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  });
});
beforeEach(() => {
  links = [];
  refunds = [];
  seen = [];
  loose = false;
});
afterAll(() => {
  useCompany(null);
  server.close();
});

const ask = (ourId: string, amountPaise = 19_900) =>
  openPage(by, { ourId, amountPaise, returnTo: "https://site.test/en/account/payments", language: "en" });

test("one payment has one page, and a new one only when the old one is over", async () => {
  const ourId = randomUUID();
  const first = await ask(ourId);
  expect(first).toEqual({ reference: "plink_1", url: "https://rzp.io/i/x" });
  expect(await ask(ourId)).toEqual(first);
  expect(links).toHaveLength(1);
  expect(links[0]).toMatchObject({
    amount: 19_900,
    currency: "INR",
    accept_partial: false,
    notify: { sms: false, email: false },
  });
  links[0]!.status = "expired";
  expect(await ask(ourId)).toMatchObject({ reference: "plink_2" });
  expect(String(links[1]!.reference_id)).toHaveLength(38);
});

test("the state of a payment is read from its link", async () => {
  await ask(randomUUID());
  expect(await paymentState(by, "plink_1")).toEqual({ state: "waiting" });
  Object.assign(links[0]!, { status: "paid", payments: [{ payment_id: "pay_9", amount: 19_900 }] });
  expect(await paymentState(by, "plink_1")).toEqual({ state: "paid", reference: "pay_9", amountPaise: 19_900 });
  Object.assign(links[0]!, { status: "expired", payments: null });
  expect(await paymentState(by, "plink_1")).toMatchObject({ state: "failed", reason: "expired" });
  expect(await paymentState(by, "plink_unknown")).toBeNull();
});

test("a refund is sent with a key of its own try and found again by our number", async () => {
  const ourId = randomUUID();
  const sent = await sendRefund(by, { ourId, key: `${ourId}-0`, paymentReference: "pay_9", amountPaise: 500 });
  expect(sent).toEqual({ state: "sent", reference: "rfnd_1", reason: null });
  expect(seen.at(-1)).toMatchObject({
    url: "/payments/pay_9/refund",
    headers: { "x-refund-idempotency": `${ourId}-0` },
  });
  // Behind a full page of others.
  refunds.unshift(
    ...Array.from({ length: 100 }, (_, i) => ({ id: `other_${i}`, amount: 1, status: "processed", notes: [] })),
  );
  refunds.at(-1)!.status = "processed";
  expect(await refundState(by, ourId)).toEqual({ state: "completed", reference: "rfnd_1", reason: null });
  expect(await refundState(by, randomUUID())).toMatchObject({ state: "sent", reference: null });
});

test("the list of a day leaves out what has not ended", async () => {
  refunds = [
    { id: "rfnd_a", amount: 5, status: "processed", notes: {} },
    { id: "rfnd_b", amount: 5, status: "pending", notes: {} },
  ];
  const list = await dayList(by, "2026-12-29");
  expect(list?.map((one) => [one.reference, one.state])).toEqual([
    ["pay_1", "paid"],
    ["pay_2", "failed"],
    ["rfnd_a", "completed"],
  ]);
  expect(seen[0]!.url).toContain(
    `from=${Date.parse("2026-12-28T18:30:00Z") / 1000}&to=${Date.parse("2026-12-29T18:29:59Z") / 1000}`,
  );
});

test("a message counts only with their signature, and one that we do not use changes nothing", () => {
  useCompany(by);
  const ourId = randomUUID();
  const read = (body: object, secret = "whsec") => {
    const raw = Buffer.from(JSON.stringify(body));
    return readNotice(raw, {
      "x-razorpay-signature": createHmac("sha256", secret).update(raw).digest("hex"),
      "x-razorpay-event-id": "event-1",
    });
  };
  const paid = {
    event: "payment_link.paid",
    payload: {
      payment_link: { entity: { reference_id: `${ourId}-2` } },
      payment: { entity: { id: "pay_9", amount: 19_900 } },
    },
  };
  expect(read(paid)).toEqual({ id: "event-1", type: "payment.paid", reference: "pay_9", ourId, amountPaise: 19_900 });
  expect(read(paid, "another")).toBeNull();
  const refunded = {
    event: "refund.failed",
    payload: { refund: { entity: { id: "rfnd_1", amount: 5, notes: { ourId } } } },
  };
  expect(read(refunded)).toMatchObject({ type: "refund.failed", reference: "rfnd_1", ourId });
  expect(read({ event: "order.paid", payload: {} })).toBe("other");
});

const wait = () => AbortSignal.timeout(20_000);

test("a new page says all that we decided about it", async () => {
  const ourId = randomUUID();
  await ask(ourId);
  const made = seen.at(-1)!;
  expect(made).toMatchObject({
    method: "POST",
    url: "/payment_links",
    headers: { "content-type": "application/json" },
  });
  expect(made.body).toMatchObject({
    reference_id: ourId,
    reminder_enable: false,
    notes: { ourId },
    callback_url: "https://site.test/en/account/payments",
    callback_method: "get",
  });
  // It ends after two days.
  expect(Math.abs(Number(made.body.expire_by) - Date.now() / 1000 - 2 * 86_400)).toBeLessThan(60);
  expect(seen[0]!.headers).not.toHaveProperty("content-type");
});

test("a page with another amount is not given again, and one that was paid is", async () => {
  const ourId = randomUUID();
  await ask(ourId);
  expect(await ask(ourId, 25_000)).toMatchObject({ reference: "plink_2" });
  expect(links[1]).toMatchObject({ amount: 25_000, reference_id: `${ourId}-2` });
  links[1]!.status = "paid";
  expect(await ask(ourId, 25_000)).toMatchObject({ reference: "plink_2" });
  expect(links).toHaveLength(2);
});

test("a page of somebody else is never taken for ours", async () => {
  loose = true;
  await ask(randomUUID());
  expect(await ask(randomUUID())).toMatchObject({ reference: "plink_2" });
});

test("after nine pages that ended something is wrong, and no tenth is made", async () => {
  const ourId = randomUUID();
  links = Array.from({ length: 9 }, (_, i) => ({
    id: `plink_${i + 1}`,
    status: i < 8 ? "expired" : "cancelled",
    amount: 19_900,
    short_url: "https://rzp.io/i/x",
    reference_id: i ? `${ourId}-${i + 1}` : ourId,
  }));
  await expect(
    by.open({ ourId, amountPaise: 19_900, returnTo: "https://site.test", language: "en" }, wait()),
  ).rejects.toThrow("too many links");
  expect(await ask(ourId)).toBeNull();
  links.pop();
  expect(await ask(ourId)).toMatchObject({ reference: "plink_9" });
});

test("only a page that was paid in full counts as paid", async () => {
  await ask(randomUUID());
  const payments = [{ payment_id: "pay_9", amount: 100 }];
  for (const [change, state] of [
    [{ status: "partially_paid", payments }, "waiting"],
    [{ status: "paid", payments: [] }, "waiting"],
    [{ status: "cancelled", payments: null }, "failed"],
  ] as const) {
    Object.assign(links[0]!, change);
    expect(await paymentState(by, "plink_1")).toMatchObject({ state });
  }
});

test("a wrong key and an endless list are errors, not empty answers", async () => {
  const wrong = razorpay({
    id: "rzp_test",
    secret: "old",
    noticeSecret: "whsec",
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  });
  await expect(wrong.day("2026-12-29", wait())).rejects.toThrow("razorpay 401");
  expect(await dayList(wrong, "2026-12-29")).toBeNull();

  const others = Array.from({ length: 5000 }, (_, i) => ({
    id: `other_${i}`,
    amount: 1,
    status: "processed",
    notes: null,
  }));
  refunds = others;
  await expect(by.refundState(randomUUID(), wait())).rejects.toThrow("the list is too long");
  refunds = others.slice(1);
  expect(await by.refundState(randomUUID(), wait())).toMatchObject({ state: "sent", reference: null });
});

test("a payment that was given back stays in the list of its day", async () => {
  const list = await razorpay({
    id: "rzp_test",
    secret: "secret",
    noticeSecret: "whsec",
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/given-back`,
  }).day("2026-12-29", wait());
  expect(list).toEqual([{ kind: "payment", reference: "pay_4", amountPaise: 300, state: "paid" }]);
});

test("a signed message about something made by hand on their website changes nothing", () => {
  const read = (body: object) => {
    const raw = Buffer.from(JSON.stringify(body));
    const signature = createHmac("sha256", "whsec").update(raw).digest("hex");
    return by.notice(raw, { "x-razorpay-signature": signature, "x-razorpay-event-id": "event-2" });
  };
  const ourId = randomUUID();
  const refund = (notes: unknown) => ({ refund: { entity: { id: "rfnd_1", amount: 5, notes } } });
  expect(read({ event: "refund.processed", payload: refund({ ourId }) })).toEqual({
    id: "event-2",
    type: "refund.completed",
    reference: "rfnd_1",
    ourId,
    amountPaise: 5,
  });
  for (const body of [
    { event: "payment_link.paid", payload: {} },
    { event: "payment_link.paid", payload: { payment_link: {}, payment: {} } },
    { event: "payment_link.paid", payload: { payment_link: { entity: { reference_id: "Fair stall 4" } } } },
    { event: "payment_link.paid" },
    { event: "refund.processed", payload: {} },
    { event: "refund.processed", payload: refund(null) },
    { event: "refund.failed", payload: refund([]) },
    { event: "refund.failed", payload: refund({ ourId: "Fair" }) },
    { event: "refund.created", payload: refund({ ourId }) },
  ]) {
    expect(read(body), JSON.stringify(body)).toBeUndefined();
  }
  // Without a signature, or with one that is no such text, it is from nobody.
  expect(by.notice(Buffer.from("{}"), {})).toBeNull();
  expect(by.notice(Buffer.from("{}"), { "x-razorpay-signature": "zz" })).toBeNull();
});
