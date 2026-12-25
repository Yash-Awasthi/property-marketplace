import { createHmac } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { same } from "../../crypto.ts";
import { now, sql } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn, staff } from "../../http.ts";

export function payments(app: FastifyInstance) {
  const { db } = app;

  app.get("/me/invoices", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("payment")
      .where("accountId", "=", person.id)
      .select((eb) => [
        "id",
        "amountPaise",
        "status",
        "invoiceNumber",
        "createdAt",
        "paidAt",
        sql<
          unknown[]
        >`(select coalesce(json_agg(json_build_object('amountPaise', r.amount_paise, 'status', r.status, 'reason', r.reason, 'dueAt', r.due_at) order by r.created_at), '[]')
          from refund r where r.payment_id = ${eb.ref("payment.id")})`.as("refunds"),
      ])
      .orderBy("createdAt", "desc")
      .limit(100)
      .execute();
    return { items };
  });

  /** The payment company sends notices more than once and in any order. Each one is used once. */
  app.post("/payments/notices", async (request, reply) => {
    if (!env.PAYMENT_SECRET) throw new AppError("SWITCHED_OFF");
    const text = JSON.stringify(request.body);
    const expected = createHmac("sha256", env.PAYMENT_SECRET).update(text).digest();
    const given = Buffer.from(String(request.headers["x-signature"] ?? ""), "hex");
    if (!same(expected, given)) throw new AppError("NOT_ALLOWED");
    const body = z
      .object({
        id: z.string().min(1).max(100),
        type: z.enum(["payment.paid", "payment.failed", "refund.completed", "refund.failed"]),
        reference: z.string().min(1).max(100),
        ourId: z.uuid(),
        amountPaise: z.int().positive(),
      })
      .parse(request.body);
    await asSystem(() =>
      db.transaction().execute(async (trx) => {
        const first = await trx
          .insertInto("paymentNotice")
          .values({ providerEventId: body.id, payload: text, processedAt: now })
          .onConflict((conflict) => conflict.doNothing())
          .returning("providerEventId")
          .executeTakeFirst();
        if (!first) return;
        if (body.type.startsWith("payment.")) {
          const payment = await trx
            .selectFrom("payment")
            .where("id", "=", body.ourId)
            .selectAll()
            .forUpdate()
            .executeTakeFirst();
          // A late "failed" must never undo a payment that arrived.
          if (!payment || payment.status === "paid") return;
          if (payment.amountPaise !== body.amountPaise) throw new AppError("BAD_REQUEST");
          const paid = body.type === "payment.paid";
          await trx
            .updateTable("payment")
            .set({
              status: paid ? "paid" : "failed",
              providerReference: body.reference,
              ...(paid && {
                paidAt: now,
                invoiceNumber: sql`'INV-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-' || lpad(nextval('invoice_number')::text, 7, '0')`,
              }),
            })
            .where("id", "=", payment.id)
            .execute();
          if (paid && payment.campaignId) {
            await trx
              .updateTable("campaign")
              .set({ status: "checking" })
              .where("id", "=", payment.campaignId)
              .where("status", "=", "draft")
              .execute();
          }
        } else {
          await trx
            .updateTable("refund")
            .set({
              status: body.type === "refund.completed" ? "completed" : "failed",
              providerReference: body.reference,
            })
            .where("id", "=", body.ourId)
            .where("status", "in", ["approved", "sent"])
            .execute();
        }
      }),
    );
    return reply.status(200).send({ received: true });
  });

  app.post("/staff/payments/:id/refund", async (request, reply) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ amountPaise: z.int().positive(), reason: z.string().trim().min(5).max(500) })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const payment = await trx
        .selectFrom("payment")
        .where("id", "=", id)
        .select(["amountPaise", "status", "accountId"])
        .executeTakeFirst();
      if (!payment) throw new AppError("NOT_FOUND");
      if (payment.accountId === person.id) throw new AppError("NOT_ALLOWED");
      const { refunded } = await trx
        .selectFrom("refund")
        .where("paymentId", "=", id)
        .where("status", "!=", "failed")
        .select(sql<number>`coalesce(sum(amount_paise), 0)`.as("refunded"))
        .executeTakeFirstOrThrow();
      if (payment.status !== "paid" || refunded + body.amountPaise > payment.amountPaise)
        throw new AppError("WRONG_STEP");
      const row = await trx
        .insertInto("refund")
        .values({
          paymentId: id,
          amountPaise: body.amountPaise,
          reason: body.reason,
          automatic: false,
          dueAt: sql`now() + interval '7 days'`,
        })
        .returning(["id", "status", "dueAt"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "refund.approve", { type: "payment", id }, body.reason, {
        amountPaise: body.amountPaise,
      });
      return row;
    });
    return reply.status(201).send(saved);
  });
}
