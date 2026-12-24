import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, limit, signedIn, staff } from "../../http.ts";

export function professionals(app: FastifyInstance) {
  const { db } = app;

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
}
