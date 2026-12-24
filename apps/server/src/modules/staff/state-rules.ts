import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit } from "../../audit.ts";
import { sql } from "../../db.ts";
import { change, staff } from "../../http.ts";
import { stateRules } from "../../state-rules.ts";
import { reason } from "./shared.ts";

export function stateRuleSets(app: FastifyInstance) {
  const { db } = app;

  app.get("/staff/state-rules", async (request) => {
    staff(request, "admin");
    const items = await db
      .selectFrom("stateRuleSet")
      .selectAll()
      .orderBy("stateCode")
      .orderBy("version", "desc")
      .execute();
    return { items };
  });

  app.post("/staff/state-rules", async (request, reply) => {
    staff(request, "admin");
    const body = z
      .object({
        stateCode: z.string().regex(/^[A-Z]{2}$/),
        openToPublic: z.boolean(),
        rules: stateRules,
        sources: z.array(z.object({ title: z.string().min(3), url: z.url(), checkedOn: z.iso.date() })).min(1),
        reviewedBy: z.string().trim().min(3).max(200),
        effectiveFrom: z.iso.date(),
        reason,
      })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const { last } = await trx
        .selectFrom("stateRuleSet")
        .where("stateCode", "=", body.stateCode)
        .select(sql<number>`coalesce(max(version), 0)`.as("last"))
        .executeTakeFirstOrThrow();
      const row = await trx
        .insertInto("stateRuleSet")
        .values({
          stateCode: body.stateCode,
          version: last + 1,
          openToPublic: body.openToPublic,
          rules: JSON.stringify(body.rules),
          sources: JSON.stringify(body.sources),
          reviewedBy: body.reviewedBy,
          effectiveFrom: body.effectiveFrom,
        })
        .returning(["id", "version"])
        .executeTakeFirstOrThrow();
      await audit(trx, person.id, "state_rules.add", { type: "state_rules", id: row.id }, body.reason, {
        state: body.stateCode,
        version: row.version,
      });
      return row;
    });
    return reply.status(201).send(saved);
  });
}
