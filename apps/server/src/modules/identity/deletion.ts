import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { now, sql } from "../../db.ts";
import { change } from "../../http.ts";
import { recordSecurity } from "../../security.ts";
import { forget } from "./shared.ts";

export function deletion(app: FastifyInstance) {
  app.post("/me/data-requests", async (request, reply) => {
    const body = z
      .object({
        kind: z.enum(["download", "correct", "delete", "nominate"]),
        details: z.string().max(2000).default(""),
      })
      .parse(request.body);
    const saved = await change(request, async (trx, person) => {
      const row = await trx
        .insertInto("dataRequest")
        .values({
          accountId: person.id,
          kind: body.kind,
          details: JSON.stringify({ text: body.details }),
          dueAt: sql`now() + interval '30 days'`,
        })
        .returning(["id", "dueAt"])
        .executeTakeFirstOrThrow();
      if (body.kind === "delete") {
        await trx
          .updateTable("offer")
          .set({ status: "closed", closedReason: "account deleted", updatedAt: now })
          .where("sellerId", "=", person.id)
          .where("status", "in", ["draft", "checking", "live", "paused"])
          .execute();
        await trx
          .updateTable("account")
          .set({
            // The number is free to be used again. The encrypted copy stays for the year the law asks.
            status: "deleted",
            deletedAt: now,
            displayName: "Deleted user",
            phoneHash: null,
            emailHash: null,
          })
          .where("id", "=", person.id)
          .execute();
        await trx.updateTable("session").set({ revokedAt: now }).where("accountId", "=", person.id).execute();
        await trx.deleteFrom("nominee").where("accountId", "=", person.id).execute();
        await recordSecurity(trx, request, "account_deleted", person.id);
      }
      return row;
    });
    if (body.kind === "delete") forget(reply);
    return reply.status(201).send(saved);
  });
}
