import type { FastifyInstance } from "fastify";
import { z } from "zod";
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
