import { createHmac } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../audit.ts";
import { same } from "../crypto.ts";
import { type Db, now, sql, type Trx } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { change, idParam, limit, signedIn, staff } from "../http.ts";

const FEATURES = ["platform_fee", "advertising"] as const;
type Feature = (typeof FEATURES)[number];
/** Cost of showing one advert once. */
const VIEW_PAISE = 10;

export async function isOn(db: Db | Trx, feature: Feature): Promise<boolean> {
  const row = await db.selectFrom("productSetting").where("name", "=", feature).select("enabled").executeTakeFirst();
  return row?.enabled ?? false;
}
async function needOn(db: Db | Trx, feature: Feature) {
  if (!(await isOn(db, feature))) throw new AppError("SWITCHED_OFF");
}

/** One running advert for this search, or null. It is charged only when it is shown. */
export async function pickAdvert(db: Db, intent: string, localities: string[] | undefined) {
  if (!(await isOn(db, "advertising"))) return null;
  const { rows } = await sql<{ campaignId: string; propertyId: string; pricePaise: number; typedAddress: string }>`
    with chosen as (
      select c.id from campaign c join offer o on o.id = c.offer_id
      where c.status = 'running' and o.status = 'live' and o.intent = ${intent}::offer_intent
        and now() between c.starts_at and c.ends_at and c.spent_paise + ${VIEW_PAISE} <= c.budget_paise
        and (${localities ?? null}::text[] is null or c.area -> 'localities' ?| ${localities ?? null}::text[])
      order by random() limit 1 for update of c skip locked
    )
    update campaign c set spent_paise = spent_paise + ${VIEW_PAISE}
    from chosen, offer o, property p
    where c.id = chosen.id and o.id = c.offer_id and p.id = o.property_id
    returning c.id as campaign_id, p.id as property_id, o.price_paise, p.typed_address`.execute(db);
  return rows[0] ? { ...rows[0], label: "advert" } : null;
}

export async function commerce(app: FastifyInstance) {
  const { db } = app;

  app.get("/features", async () => ({
    platformFee: await isOn(db, "platform_fee"),
    advertising: await isOn(db, "advertising"),
    maskedCalls: false,
    pushKey: env.PUSH_PUBLIC_KEY ?? null,
  }));

  app.put("/staff/features/:name", async (request) => {
    staff(request, "admin");
    const { name } = z.object({ name: z.enum(FEATURES) }).parse(request.params);
    const body = z.object({ enabled: z.boolean(), reason: z.string().trim().min(5).max(500) }).parse(request.body);
    return change(request, async (trx, person) => {
      await trx
        .updateTable("productSetting")
        .set({ enabled: body.enabled, changedBy: person.id, changedAt: now })
        .where("name", "=", name)
        .execute();
      await audit(
        trx,
        person.id,
        `feature.${body.enabled ? "on" : "off"}`,
        { type: "feature", id: null },
        body.reason,
        { name },
      );
      return { name, enabled: body.enabled };
    });
  });

  // Plans and payments ------------------------------------------------------

  const withTax = <T extends { pricePaise: number; taxPercent: number }>(plan: T) => {
    const taxPaise = Math.round((plan.pricePaise * plan.taxPercent) / 100);
    return { ...plan, taxPaise, totalPaise: plan.pricePaise + taxPaise };
  };
  const openPlans = () =>
    db
      .selectFrom("plan")
      .where("activeFrom", "<=", now)
      .where((eb) => eb.or([eb("activeTo", "is", null), eb("activeTo", ">", now)]))
      .select(["id", "name", "pricePaise", "taxPercent", "days", "promises", "refundTerms"]);

  app.get("/plans", async () => {
    if (!(await isOn(db, "platform_fee"))) return { free: true, items: [] };
    return { free: false, items: (await openPlans().orderBy("pricePaise").execute()).map(withTax) };
  });

  app.post("/subscriptions", async (request, reply) => {
    const { planId } = z.object({ planId: z.uuid() }).parse(request.body);
    await needOn(db, "platform_fee");
    const plan = await openPlans().where("id", "=", planId).executeTakeFirst();
    if (!plan) throw new AppError("NOT_FOUND");
    const priced = withTax(plan);
    const saved = await change(request, async (trx, person) => {
      const { id } = await trx
        .insertInto("subscription")
        .values({
          accountId: person.id,
          planId,
          // Later changes to the plan cannot change what this person bought.
          termsCopy: JSON.stringify(priced),
          startsAt: now,
          endsAt: sql`now() + make_interval(days => ${plan.days})`,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      const payment = await trx
        .insertInto("payment")
        .values({ accountId: person.id, subscriptionId: id, amountPaise: priced.totalPaise })
        .returning(["id", "amountPaise", "status"])
        .executeTakeFirstOrThrow();
      return { id, payment, taxPaise: priced.taxPaise, totalPaise: priced.totalPaise };
    });
    return reply.status(201).send(saved);
  });

  app.delete("/subscriptions/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("subscription")
        .set({ cancelledAt: now })
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("cancelledAt", "is", null)
        .returning(["id", "endsAt", "cancelledAt"])
        .executeTakeFirst();
      if (!row) throw new AppError("NOT_FOUND");
      return row;
    });
  });

  app.get("/me/subscriptions", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("subscription")
      .innerJoin("payment", "payment.subscriptionId", "subscription.id")
      .where("subscription.accountId", "=", person.id)
      .select([
        "subscription.id",
        "subscription.termsCopy",
        "subscription.startsAt",
        "subscription.endsAt",
        "subscription.cancelledAt",
        "payment.status",
      ])
      .orderBy("subscription.startsAt", "desc")
      .execute();
    return { items };
  });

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
    await db.transaction().execute(async (trx) => {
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
          .set({ status: body.type === "refund.completed" ? "completed" : "failed", providerReference: body.reference })
          .where("id", "=", body.ourId)
          .where("status", "in", ["approved", "sent"])
          .execute();
      }
    });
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

  app.post("/staff/plans", async (request, reply) => {
    staff(request, "admin");
    const body = z
      .object({
        name: z.string().trim().min(2).max(80),
        pricePaise: z.int().positive(),
        taxPercent: z.number().min(0).max(100),
        days: z.int().min(1).max(366),
        promises: z.object({ checkHours: z.int().positive().optional() }),
        refundTerms: z.string().trim().min(10).max(2000),
      })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const row = await trx
        .insertInto("plan")
        .values({ ...body, promises: JSON.stringify(body.promises), activeFrom: now })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "plan.add", { type: "plan", id: row.id }, body.name);
      return row;
    });
    return reply.status(201).send(saved);
  });

  // Advertising -------------------------------------------------------------

  app.get("/campaigns", async (request) => {
    const person = signedIn(request);
    if (!(await isOn(db, "advertising"))) return { open: false, items: [] };
    const items = await db
      .selectFrom("campaign")
      .where("accountId", "=", person.id)
      .selectAll()
      .orderBy("id", "desc")
      .execute();
    return { open: true, items };
  });

  app.post("/campaigns", async (request, reply) => {
    const body = z
      .object({
        offerId: z.uuid(),
        localities: z.array(z.uuid()).min(1).max(50),
        budgetPaise: z.int().min(100_00),
        startsAt: z.iso.datetime({ offset: true }),
        endsAt: z.iso.datetime({ offset: true }),
      })
      .refine((value) => value.endsAt > value.startsAt, "The end must be after the start")
      .parse(request.body);
    await needOn(db, "advertising");
    const saved = await change(request, async (trx, person) => {
      const offer = await trx
        .selectFrom("offer")
        .innerJoin("property", "property.id", "offer.propertyId")
        .where("offer.id", "=", body.offerId)
        .where("offer.sellerId", "=", person.id)
        .where("offer.status", "=", "live")
        .select(["offer.id", "property.type"])
        .executeTakeFirst();
      if (!offer) throw new AppError("NOT_FOUND");
      const rera = await trx
        .selectFrom("verification")
        .where("accountId", "=", person.id)
        .where("kind", "=", "rera_project")
        .where("result", "=", "passed")
        .where((eb) => eb.or([eb("expiresAt", "is", null), eb("expiresAt", ">", now)]))
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (offer.type === "project" && !rera) throw new AppError("RERA_NEEDED");
      const campaign = await trx
        .insertInto("campaign")
        .values({
          accountId: person.id,
          offerId: offer.id,
          isProject: offer.type === "project",
          reraVerificationId: rera?.id ?? null,
          area: JSON.stringify({ localities: body.localities }),
          budgetPaise: body.budgetPaise,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
        })
        .returning(["id", "status"])
        .executeTakeFirstOrThrow();
      const payment = await trx
        .insertInto("payment")
        .values({ accountId: person.id, campaignId: campaign.id, amountPaise: body.budgetPaise })
        .returning(["id", "amountPaise", "status"])
        .executeTakeFirstOrThrow();
      return { ...campaign, payment };
    });
    return reply.status(201).send(saved);
  });

  app.patch("/campaigns/:id", async (request) => {
    const { id } = idParam.parse(request.params);
    const { status } = z.object({ status: z.enum(["running", "paused", "ended"]) }).parse(request.body);
    return change(request, async (trx, person) => {
      const from =
        status === "running"
          ? ["paused"]
          : status === "paused"
            ? ["running"]
            : ["draft", "checking", "running", "paused"];
      const row = await trx
        .updateTable("campaign")
        .set({ status })
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("status", "in", from)
        .returning(["id", "status", "spentPaise"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      return row;
    });
  });

  app.post("/staff/campaigns/:id/decision", async (request) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z.object({ approve: z.boolean(), reason: z.string().trim().min(5).max(500) }).parse(request.body);
    return change(request, async (trx, person) => {
      const row = await trx
        .updateTable("campaign")
        .set({ status: body.approve ? "running" : "refused" })
        .where("id", "=", id)
        .where("status", "=", "checking")
        .where("accountId", "!=", person.id)
        .returning(["id", "status"])
        .executeTakeFirst();
      if (!row) throw new AppError("WRONG_STEP");
      await audit(trx, person.id, `campaign.${row.status}`, { type: "campaign", id }, body.reason);
      return row;
    });
  });

  // Lawyers and surveyors ---------------------------------------------------

  app.get("/professionals", async (request) => {
    const { state, kind } = z
      .object({ state: z.string().length(2).default("CG"), kind: z.enum(["lawyer", "surveyor"]).optional() })
      .parse(request.query);
    const items = await db
      .selectFrom("professional")
      .where("active", "=", true)
      .where("stateCode", "=", state)
      .$if(kind !== undefined, (query) => query.where("kind", "=", kind!))
      .select(["id", "kind", "name", "licence", "paysUs", "checkedAt"])
      // People who pay us are never placed first.
      .orderBy("paysUs")
      .orderBy("name")
      .limit(100)
      .execute();
    return { items };
  });

  app.get("/me/referrals", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("referral")
      .innerJoin("professional", "professional.id", "referral.professionalId")
      .where("referral.accountId", "=", person.id)
      .select([
        "referral.id",
        "referral.status",
        "referral.createdAt",
        "referral.paymentDisclosed",
        "professional.name",
        "professional.kind",
      ])
      .orderBy("referral.createdAt", "desc")
      .execute();
    return { items };
  });

  app.post("/referrals", async (request, reply) => {
    const body = z
      .object({ professionalId: z.uuid(), propertyId: z.uuid().optional(), understoodPayment: z.boolean() })
      .parse(request.body);
    await limit(db, `referral:${signedIn(request).id}`, 10, 86_400);
    const saved = await change(request, async (trx, person) => {
      const professional = await trx
        .selectFrom("professional")
        .where("id", "=", body.professionalId)
        .where("active", "=", true)
        .select(["id", "paysUs"])
        .executeTakeFirst();
      if (!professional) throw new AppError("NOT_FOUND");
      if (professional.paysUs && !body.understoodPayment) throw new AppError("DISCLOSURE_NEEDED");
      return trx
        .insertInto("referral")
        .values({
          accountId: person.id,
          professionalId: professional.id,
          propertyId: body.propertyId ?? null,
          paymentDisclosed: professional.paysUs,
        })
        .returning(["id", "status"])
        .executeTakeFirstOrThrow();
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/professionals", async (request, reply) => {
    staff(request, "admin");
    const body = z
      .object({
        kind: z.enum(["lawyer", "surveyor"]),
        name: z.string().trim().min(2).max(120),
        licence: z.string().trim().min(2).max(80),
        stateCode: z.string().regex(/^[A-Z]{2}$/),
        paysUs: z.boolean(),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(request.body);
    const { reason, ...values } = body;
    const saved = await change(request, async (trx, person) => {
      const row = await trx
        .insertInto("professional")
        .values({ ...values, checkedAt: now, active: true })
        .returning("id")
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "professional.add", { type: "professional", id: row.id }, reason);
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.post("/staff/properties/:id/land-record", async (request, reply) => {
    staff(request, "reviewer");
    const { id } = idParam.parse(request.params);
    const body = z
      .object({ source: z.string().trim().min(3).max(200), record: z.record(z.string().max(60), z.string().max(500)) })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const property = await trx.selectFrom("property").where("id", "=", id).select("id").executeTakeFirst();
      if (!property) throw new AppError("NOT_FOUND");
      const row = await trx
        .insertInto("landRecord")
        .values({ propertyId: id, source: body.source, record: JSON.stringify(body.record) })
        .returning(["id", "fetchedAt"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "land_record.add", { type: "property", id }, body.source);
      return row;
    });
    return reply.status(201).send(saved);
  });

  app.get("/trust-report", async () => {
    const items = await db
      .selectFrom("trustReport")
      .where("publishedAt", "is not", null)
      .select(["month", "figures", "method", "publishedAt"])
      .orderBy("month", "desc")
      .limit(36)
      .execute();
    return { items };
  });

  // Browser notices ---------------------------------------------------------

  app.post("/me/push-subscriptions", async (request, reply) => {
    const body = z
      .object({
        endpoint: z.url({ protocol: /^https$/ }).max(1000),
        keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
      })
      .parse(request.body);
    if (!PUSH_HOSTS.test(new URL(body.endpoint).hostname)) throw new AppError("BAD_REQUEST");
    await change(request, (trx, person) =>
      trx
        .insertInto("pushSubscription")
        .values({ endpoint: body.endpoint, accountId: person.id, keys: JSON.stringify(body.keys) })
        .onConflict((conflict) =>
          conflict.column("endpoint").doUpdateSet({ accountId: person.id, keys: JSON.stringify(body.keys) }),
        )
        .execute(),
    );
    return reply.status(204).send();
  });
}

/** The server calls this address later, so only the known browser services are accepted. */
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;
