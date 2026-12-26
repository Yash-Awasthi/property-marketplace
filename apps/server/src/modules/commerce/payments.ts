import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { audit } from "../../audit.ts";
import { lock, now, sql, type Trx } from "../../db.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, languageOf, limit, signedIn, staff } from "../../http.ts";
import { company, openPage, readNotice } from "../../payment-company.ts";
import { askPayment, askRefund, refundUnused, settlePayment, settleRefund } from "../../payments.ts";
import { settings, switches } from "../../settings.ts";
import { invoiceDocument } from "./invoice.ts";

/** The first two digits of a tax number and the state they stand for. */
const TAX_STATES: Record<string, string> = Object.fromEntries(
  (
    "01JK 02HP 03PB 04CH 05UK 06HR 07DL 08RJ 09UP 10BR 11SK 12AR 13NL 14MN 15MZ 16TR 17ML 18AS 19WB 20JH " +
    "21OD 22CG 23MP 24GJ 25DN 26DN 27MH 28AP 29KA 30GA 31LD 32KL 33TN 34PY 35AN 36TS 37AP 38LA"
  )
    .split(" ")
    .map((pair) => [pair.slice(0, 2), pair.slice(2)]),
);

/** The order can still begin when its money arrives. */
const stillWanted = sql<boolean>`not exists (select 1 from subscription s where s.id = payment.subscription_id and s.cancelled_at is not null)
  and (payment.campaign_id is null or exists (select 1 from campaign c join offer o on o.id = c.offer_id
    where c.id = payment.campaign_id and c.status = 'draft' and c.ends_at > now() and o.status = 'live'))`;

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
        sql<boolean>`status <> 'paid' and ${stillWanted}`.as("payable"),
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
      .select(["id", "amountPaise", "status", "orderReference", stillWanted.as("wanted")])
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
    // The invoice cannot be corrected, and the tax on it depends on the state.
    const state = billTo.taxNumber && TAX_STATES[billTo.taxNumber.slice(0, 2)];
    if (state && state !== billTo.stateCode) {
      throw new AppError("BAD_REQUEST", {
        fields: { stateCode: "The tax number belongs to another state" },
        problems: { stateCode: { code: "wrong_choice" } },
      });
    }
    const payment = await own(person.id, id);
    if (!payment) throw new AppError("NOT_FOUND");
    if (payment.status === "paid" || !payment.wanted) throw new AppError("WRONG_STEP");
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
          pageOpenedAt: now,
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
      .where((eb) =>
        eb.or([eb("refund.status", "=", "failed"), eb("refund.dueAt", "<", now), eb("refund.noAnswer", ">=", 5)]),
      )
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
      const row = await asSystem(async () => {
        const sent = await trx
          .updateTable("refund")
          // The count goes on: a try with the key of an earlier one would do nothing.
          .set({ status: "approved", tries: sql`tries + 1`, nextTryAt: now })
          .where("id", "=", id)
          .where("status", "=", "failed")
          .returning(["id", "status", "paymentId"])
          .executeTakeFirst()
          .catch(tooMuch);
        if (!sent) throw new AppError("WRONG_STEP");
        await endPlan(trx, sent.paymentId);
        return sent;
      });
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
        .select(["accountId", "campaignId", "secondOf"])
        .executeTakeFirst();
      if (!payment) throw new AppError("NOT_FOUND");
      if (payment.accountId === person.id) throw new AppError("NOT_ALLOWED");
      // The check in the database locks the payment, which staff may only read.
      const row = await asSystem(async () => {
        const advert = payment.secondOf ? null : payment.campaignId;
        const ends = advert && (await takeFromBudget(trx, advert, body.amountPaise));
        const made = await askRefund(trx, id, body.amountPaise, body.reason, false).catch(tooMuch);
        await endPlan(trx, id);
        if (ends) await refundUnused(trx, advert, "The advert ended before its budget was used");
        return made;
      });
      await audit(trx, person.id, "refund.approve", { type: "payment", id }, body.reason, {
        amountPaise: body.amountPaise,
      });
      return row;
    });
    return reply.status(201).send(saved);
  });
}

/** The database refuses to give back more than was paid, also when two refunds come at once. */
function tooMuch(error: unknown): never {
  throw (error as { code?: string }).code === "23514" ? new AppError("WRONG_STEP") : error;
}

/** A plan ends when all of its money goes back. What was bought to follow it begins so much earlier. */
async function endPlan(trx: Trx, paymentId: string): Promise<void> {
  const plan = await trx
    .selectFrom("payment")
    .innerJoin("subscription", "subscription.id", "payment.subscriptionId")
    .where("payment.id", "=", paymentId)
    .where("payment.secondOf", "is", null)
    .where("subscription.endsAt", ">", now)
    .where(
      sql<boolean>`payment.amount_paise = (select sum(amount_paise) from refund r where r.payment_id = payment.id and r.status <> 'failed')`,
    )
    .select(["subscription.id", "subscription.accountId"])
    .executeTakeFirst();
  if (!plan) return;
  await lock(trx, `plans|${plan.accountId}`);
  await sql`
    with gone as (select id, account_id, plan_id, ends_at, ends_at - greatest(now(), starts_at) as days
      from subscription where id = ${plan.id}),
    next as (update subscription s set starts_at = s.starts_at - gone.days, ends_at = s.ends_at - gone.days
      from gone where s.account_id = gone.account_id and s.plan_id = gone.plan_id and s.id <> gone.id
        and s.starts_at >= gone.ends_at)
    update subscription set cancelled_at = coalesce(cancelled_at, now()), ends_at = now(),
      starts_at = least(starts_at, now() - interval '1 microsecond') where id = ${plan.id}`.execute(trx);
}

/** What goes back cannot be spent as well. True when too little is left for one more view and the advert ended. */
async function takeFromBudget(trx: Trx, campaignId: string, amountPaise: number): Promise<boolean> {
  const campaign = await trx
    .selectFrom("campaign")
    .where("id", "=", campaignId)
    .select(["status", "budgetPaise", "spentPaise", "viewPaise"])
    .forUpdate()
    .executeTakeFirstOrThrow();
  // The rest of an advert that is over went back already.
  if (!["checking", "running", "paused"].includes(campaign.status)) throw new AppError("WRONG_STEP");
  const left = campaign.budgetPaise - campaign.spentPaise - amountPaise;
  if (left < 0) throw new AppError("WRONG_STEP");
  const ends = left < (campaign.viewPaise ?? settings.adverts.viewPaise);
  await trx
    .updateTable("campaign")
    .set(ends ? { status: "ended" } : { budgetPaise: campaign.budgetPaise - amountPaise })
    .where("id", "=", campaignId)
    .execute();
  return ends;
}
