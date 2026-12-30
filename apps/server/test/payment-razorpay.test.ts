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
      return send({ payment_links: links.filter((one) => one.reference_id === url.searchParams.get("reference_id")) });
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
