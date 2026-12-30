import { createHmac } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { same } from "../../crypto.ts";
import { env } from "../../env.ts";
import { AppError } from "../../errors.ts";
import { limit } from "../../limits.ts";
import { codeUndelivered } from "./codes.ts";

/** Everything else that Meta tells is passed over. */
const news = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            statuses: z
              .array(z.object({ id: z.string().max(300), status: z.string(), recipient_id: z.string().max(20) }))
              .default([]),
          }),
        }),
      ),
    }),
  ),
});

/** The fate of messages, told by Meta. */
export function whatsApp(app: FastifyInstance) {
  const { db } = app;

  /** Meta asks this once, when the address is entered in its console. */
  app.get("/whatsapp/notices", async (request, reply) => {
    const asked = z
      .object({
        "hub.mode": z.literal("subscribe"),
        "hub.verify_token": z.string(),
        "hub.challenge": z.string().regex(/^\w{1,100}$/),
      })
      .safeParse(request.query);
    const known = env.WHATSAPP_VERIFY;
    if (!known || !asked.success || !same(Buffer.from(asked.data["hub.verify_token"]), Buffer.from(known)))
      throw new AppError("NOT_FOUND");
    return reply.type("text/plain").send(asked.data["hub.challenge"]);
  });

  app.register(async (app) => {
    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", { parseAs: "buffer" }, (_request, body, done) => done(null, body));
    app.post("/whatsapp/notices", { config: { who: "anyone" } }, async (request, reply) => {
      await limit(db, `whatsapp-news:${request.ip}`, 3000, 60);
      const { body } = request;
      const secret = env.WHATSAPP_APP_SECRET;
      const given = Buffer.from(String(request.headers["x-hub-signature-256"] ?? "").replace(/^sha256=/, ""), "hex");
      if (!secret || !Buffer.isBuffer(body) || !same(createHmac("sha256", secret).update(body).digest(), given))
        throw new AppError("NOT_FOUND");
      let said: unknown = null;
      try {
        said = JSON.parse(body.toString());
      } catch {}
      const { data } = news.safeParse(said);
      const failed = (data?.entry ?? [])
        .flatMap((entry) => entry.changes.flatMap((change) => change.value.statuses))
        .filter((message) => message.status === "failed");
      for (const { id, recipient_id: to } of failed) {
        await codeUndelivered(db, id, `+${to}`).catch((error) => request.log.error({ err: error }, "no SMS instead"));
      }
      return reply.status(204).send();
    });
  });
}
