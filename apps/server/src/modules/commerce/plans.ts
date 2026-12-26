import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { lock, now, sql } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, signedIn, staff } from "../../http.ts";
import { isOn, needOn } from "./features.ts";

export function plans(app: FastifyInstance) {
  const { db } = app;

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
      // A second press must not make a second order, also when both arrive at once.
      await lock(trx, `order|${person.id}`);
      const open = await trx
        .selectFrom("subscription")
        .innerJoin("payment", "payment.subscriptionId", "subscription.id")
        .where("subscription.accountId", "=", person.id)
        .where("subscription.planId", "=", planId)
        .where("subscription.cancelledAt", "is", null)
        .where("payment.status", "!=", "paid")
        .where("payment.amountPaise", "=", priced.totalPaise)
        .select(["subscription.id", "payment.id as paymentId", "payment.amountPaise", "payment.status"])
        .limit(1)
        .executeTakeFirst();
      if (open) {
        const payment = { id: open.paymentId, amountPaise: open.amountPaise, status: open.status };
        return { id: open.id, payment, taxPaise: priced.taxPaise, totalPaise: priced.totalPaise };
      }
      const { id } = await trx
        .insertInto("subscription")
        .values({
          accountId: person.id,
          planId,
          // Later changes to the plan cannot change what this person bought.
          termsCopy: JSON.stringify(priced),
          // Counted anew when the money arrives.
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
      .where("payment.secondOf", "is", null)
      .select([
        "subscription.id",
        "subscription.termsCopy",
        "subscription.startsAt",
        "subscription.endsAt",
        "subscription.cancelledAt",
        "payment.status",
        "payment.id as paymentId",
      ])
      .orderBy("subscription.startsAt", "desc")
      .execute();
    return { items };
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
}
