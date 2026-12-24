import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { now } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, languageOf, signedIn } from "../../http.ts";
import { CHANNELS, type Channel, DEFAULT_CHANNELS, TOPICS, type Topic } from "../../notify.ts";
import { noticeText } from "../../templates.ts";

export function notices(app: FastifyInstance) {
  const { db } = app;

  app.get("/me/notifications", async (request) => {
    const person = signedIn(request);
    const items = await db
      .selectFrom("notification")
      .where("accountId", "=", person.id)
      .where("channel", "=", "site")
      .select(["id", "topic", "template", "data", "createdAt", "readAt"])
      .orderBy("createdAt", "desc")
      .limit(50)
      .execute();
    return {
      items: items.map((item) => ({ ...item, text: noticeText(item.template, languageOf(request)) })),
      unread: items.filter((item) => !item.readAt).length,
    };
  });

  app.post("/me/notifications/read", async (request, reply) => {
    await change(request, (trx, person) =>
      trx
        .updateTable("notification")
        .set({ readAt: now })
        .where("accountId", "=", person.id)
        .where("readAt", "is", null)
        .execute(),
    );
    return reply.status(204).send();
  });

  const topicsOf = async (accountId: string) => {
    const saved = await db.selectFrom("notificationChoice").where("accountId", "=", accountId).selectAll().execute();
    const on = (topic: Topic, channel: Channel) =>
      saved.find((choice) => choice.topic === topic && choice.channel === channel)?.enabled ??
      DEFAULT_CHANNELS[topic].includes(channel);
    return {
      topics: Object.fromEntries(TOPICS.map((topic) => [topic, CHANNELS.filter((channel) => on(topic, channel))])),
    };
  };

  app.get("/me/notification-choices", async (request) => topicsOf(signedIn(request).id));

  app.put("/me/notification-choices", async (request) => {
    const { choices } = z
      .object({
        choices: z
          .array(z.object({ topic: z.enum(TOPICS), channel: z.enum(CHANNELS), enabled: z.boolean() }))
          .min(1)
          .max(TOPICS.length * CHANNELS.length),
      })
      .parse(request.body);
    if (choices.some((choice) => choice.topic === "security" && choice.channel === "site" && !choice.enabled)) {
      throw new AppError("BAD_REQUEST", { fields: { security: "Security notices stay on" } });
    }
    await change(request, (trx, person) =>
      trx
        .insertInto("notificationChoice")
        .values(choices.map((choice) => ({ ...choice, accountId: person.id })))
        .onConflict((conflict) =>
          conflict
            .columns(["accountId", "topic", "channel"])
            .doUpdateSet((eb) => ({ enabled: eb.ref("excluded.enabled") })),
        )
        .execute(),
    );
    return topicsOf(signedIn(request).id);
  });
}
