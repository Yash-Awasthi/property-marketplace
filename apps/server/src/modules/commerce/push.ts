import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../../acting.ts";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change } from "../../http.ts";

export function push(app: FastifyInstance) {
  // Browser notices ---------------------------------------------------------

  app.post("/me/push-subscriptions", async (request, reply) => {
    const body = z
      .object({
        endpoint: z.url({ protocol: /^https$/ }).max(1000),
        keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
      })
      .parse(request.body);
    if (!PUSH_HOSTS.test(new URL(body.endpoint).hostname)) throw new AppError("BAD_REQUEST");
    await change(request, async (trx, person) => {
      // One at a time for each account, or two new browsers could both stay.
      await trx.selectFrom("account").where("id", "=", person.id).select("id").forUpdate().execute();
      const keys = JSON.stringify(body.keys);
      // The browser may still belong to whoever used it before.
      await asSystem(() =>
        trx
          .insertInto("pushSubscription")
          .values({ endpoint: body.endpoint, accountId: person.id, sessionId: person.sessionId, keys })
          .onConflict((conflict) =>
            conflict
              .column("endpoint")
              .doUpdateSet({ accountId: person.id, sessionId: person.sessionId, keys, createdAt: now }),
          )
          .execute(),
      );
      const oldest = await trx
        .selectFrom("pushSubscription")
        .where("accountId", "=", person.id)
        .select("endpoint")
        .orderBy("createdAt", "desc")
        .offset(BROWSERS)
        .execute();
      if (oldest.length) {
        await trx
          .deleteFrom("pushSubscription")
          .where(
            "endpoint",
            "in",
            oldest.map((row) => row.endpoint),
          )
          .execute();
      }
    });
    return reply.status(204).send();
  });

  /** The browser no longer wants notices, or its person signs out. */
  app.delete("/me/push-subscriptions", async (request, reply) => {
    const { endpoint } = z.object({ endpoint: z.string().max(1000) }).parse(request.body);
    await change(request, async (trx, person) => {
      await trx
        .deleteFrom("pushSubscription")
        .where("endpoint", "=", endpoint)
        .where("accountId", "=", person.id)
        .execute();
    });
    return reply.status(204).send();
  });
}

const BROWSERS = 10;

/** The server calls this address later, so only the known browser services are accepted. */
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;
