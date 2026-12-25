import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { now, sql } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, languageOf, limit, signedIn, staff } from "../../http.ts";
import { company, openPage, readNotice } from "../../payment-company.ts";
import { askPayment, askRefund, settlePayment, settleRefund } from "../../payments.ts";
import { switches } from "../../settings.ts";
import { invoiceDocument } from "./invoice.ts";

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
        sql<boolean>`second_of is not null`.as("twice"),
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

  const own = (accountId: string, id: string) =>
    db
      .selectFrom("payment")
      .where("id", "=", id)
      .where("accountId", "=", accountId)
      .where("secondOf", "is", null)
      .select(["id", "amountPaise", "status", "orderReference"])
      .executeTakeFirst();

  /** The page of the company, where the person pays. The same one again while it is not paid. */
  app.post("/payments/:id/page", { config: { who: "active" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    const by = company();
    if (!switches.payments || !by) throw new AppError("SWITCHED_OFF");
    const billTo = z
      .object({
        name: z.string().trim().min(2).max(120),
        stateCode: z.string().regex(/^[A-Z]{2}$/),
        taxNumber: z
          .string()
          .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/)
          .optional(),
      })
      .parse(request.body);
    const payment = await own(person.id, id);
    if (!payment) throw new AppError("NOT_FOUND");
    if (payment.status === "paid") throw new AppError("WRONG_STEP");
    await limit(db, `payment-page:${person.id}`, 20, 3600);
    const language = languageOf(request) === "hi" ? "hi" : "en";
    const page = await openPage(by, {
      ourId: id,
      amountPaise: payment.amountPaise,
      returnTo: `${env.SITE_URL}/${language}/account/payments?back=${id}`,
      language,
    });
    if (!page) throw new AppError("TRY_LATER", { extra: { retryAfter: 60 } });
    await change(request, (trx) =>
      trx
        .updateTable("payment")
        .set({
          supplier: by.name,
          orderReference: page.reference,
          status: "pending",
          providerReference: null,
          billTo: JSON.stringify(billTo),
        })
        .where("id", "=", id)
        .where("status", "!=", "paid")
        .execute(),
    );
    return { url: page.url };
  });

  /** The person came back from the page. The company is asked, because the address they come back with proves nothing. */
  app.post("/payments/:id/refresh", { config: { who: "restricted" } }, async (request) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    await limit(db, `payment-refresh:${person.id}`, 60, 3600);
    const payment = await own(person.id, id);
    if (!payment) throw new AppError("NOT_FOUND");
    if (payment.status !== "paid") await asSystem(() => askPayment(db, payment));
    return { status: (await own(person.id, id))!.status };
  });

  /** A page to print or save, with the notes for money that went back. */
  app.get("/me/invoices/:id/document", async (request, reply) => {
    const { id } = idParam.parse(request.params);
    const person = signedIn(request);
    if (!(await own(person.id, id))) throw new AppError("NOT_FOUND");
    const items = await db
      .selectFrom("taxInvoice")
      .where("paymentId", "=", id)
      .selectAll()
      .orderBy("issuedAt")
      .execute();
    if (!items.length) throw new AppError("NOT_FOUND");
    return reply
      .header("content-type", "text/html; charset=utf-8")
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
      .header("cache-control", "private, no-store")
      .send(invoiceDocument(items));
  });

  app.register(async (app) => {
    // The bytes as they came, because the signature is on them.
    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", { parseAs: "buffer" }, (_request, body, done) => done(null, body));

    /** The payment company sends notices more than once and in any order. Each one is used once. */
    app.post("/payments/notices", async (request, reply) => {
      if (!env.PAYMENT_SECRET) throw new AppError("SWITCHED_OFF");
      const raw = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const news = readNotice(raw, request.headers);
      if (!news) throw new AppError("NOT_ALLOWED");
      await asSystem(() =>
        db.transaction().execute(async (trx) => {
          const first = await trx
            .insertInto("paymentNotice")
            .values({ providerEventId: news.id, payload: JSON.stringify(news), processedAt: now })
            .onConflict((conflict) => conflict.doNothing())
            .returning("providerEventId")
            .executeTakeFirst();
          if (!first) return;
          const { ourId, reference, amountPaise } = news;
          if (news.type.startsWith("payment.")) {
            await settlePayment(trx, ourId, { paid: news.type === "payment.paid", reference, amountPaise });
          } else await settleRefund(trx, ourId, { done: news.type === "refund.completed", reference });
        }),
      );
      return reply.status(200).send({ received: true });
    });
  });

  app.get("/staff/money", async (request) => {
    staff(request, "admin");
    const refunds = await db
      .selectFrom("refund")
      .innerJoin("payment", "payment.id", "refund.paymentId")
      .where("refund.status", "!=", "completed")
      .where((eb) => eb.or([eb("refund.status", "=", "failed"), eb("refund.dueAt", "<", now)]))
      .select([
        "refund.id",
        "refund.status",
        "refund.amountPaise",
        "refund.reason",
        "refund.lastError",
        "refund.tries",
        "refund.dueAt",
        "payment.accountId",
      ])
      .orderBy("refund.dueAt")
      .limit(100)
      .execute();
    const differences = await db
      .selectFrom("paymentDifference")
      .where("explainedAt", "is", null)
      .select(["id", "reference", "kind", "oursPaise", "theirsPaise"])
      .select(sql<string>`to_char(day, 'YYYY-MM-DD')`.as("day"))
      .orderBy("day")
      .limit(100)
      .execute();
    return { refunds, differences };
  });

  app.post("/staff/refunds/:id/again", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await asSystem(() =>
        trx
          .updateTable("refund")
          // The count goes on: a try with the key of an earlier one would do nothing.
          .set({ status: "approved", tries: sql`tries + 1`, nextTryAt: now })
          .where("id", "=", id)
          .where("status", "=", "failed")
          .returning(["id", "status", "paymentId"])
          .executeTakeFirst(),
      );
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, "refund.again", { type: "payment", id: row.paymentId }, reason);
      return row;
    });
  });

  app.post("/staff/payment-differences/:id/explain", async (request) => {
    staff(request, "admin");
    const { id } = idParam.parse(request.params);
    const { reason } = z.object({ reason: z.string().trim().min(5).max(500) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("paymentDifference")
        .set({ explainedBy: person.id, explainedAt: now, explanation: reason })
        .where("id", "=", id)
        .where("explainedAt", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, "payment.explained", { type: "payment_difference", id }, reason);
      return row;
    });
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
      // The check in the database locks the payment, which staff may only read.
      const row = await asSystem(() => askRefund(trx, id, body.amountPaise, body.reason, false));
      await audit(trx, person.id, "refund.approve", { type: "payment", id }, body.reason, {
        amountPaise: body.amountPaise,
      });
      return row;
    });
    return reply.status(201).send(saved);
  });
}
