import { createHmac } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { env } from "../src/env.ts";
import { type Client, startTest, type Test } from "./help.ts";
import { maker } from "./make.ts";

let t: Test;
let make: ReturnType<typeof maker>;
let admin: Client;
beforeAll(async () => {
  t = await startTest();
  make = maker(t);
  admin = await t.signIn("Clock admin");
  await t.makeStaff(admin.id, "admin");
});
afterAll(async () => {
  await t.owner.query("update product_setting set enabled = false");
  await make.stop();
  await t.stop();
});

test("a payment counts once, whoever tells of it, and no more goes back than came", async () => {
  const seller = await t.signIn("Paying seller");
  const { rows } = await t.owner.query(
    `with o as (insert into fee_order (account_id, tax_percent, total_paise) values ($1, 18, 117882) returning id)
     insert into payment (account_id, fee_order_id, amount_paise) select $1, id, 117882 from o returning id`,
    [seller.id],
  );
  const bought = { payment: rows[0] as { id: string }, totalPaise: 1178_82 };

  const notice = (id: string, type: string, amountPaise = bought.totalPaise, secret = env.PAYMENT_SECRET!) => {
    const body = { id, type, reference: `ref-${bought.payment.id}`, ourId: bought.payment.id, amountPaise };
    const sign = createHmac("sha256", secret).update(JSON.stringify(body)).digest("hex");
    return t.client().post("/payments/notices", body, { "x-signature": sign });
  };
  expect((await notice("e0", "payment.paid", bought.totalPaise, "x".repeat(32))).status).toBe(403);
  expect((await notice("e1", "payment.paid", 100)).status).toBe(400);
  await Promise.all([notice("e2", "payment.paid"), notice("e2", "payment.paid"), notice("e3", "payment.paid")]);
  await notice("e4", "payment.failed");
  const [invoice] = (await seller.get("/me/invoices")).body.items;
  expect(invoice).toMatchObject({ status: "paid", amountPaise: 1178_82, refunds: [] });
  expect(invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{7}$/);

  const back = (amountPaise: number) =>
    admin.post(`/staff/payments/${bought.payment.id}/refund`, { amountPaise, reason: "Out of goodwill" });
  expect((await back(78_82)).status).toBe(201);
  expect((await back(1100_01)).body.code).toBe("WRONG_STEP");
  expect((await back(1100_00)).status).toBe(201);
  expect((await back(100)).body.code).toBe("WRONG_STEP");
});
