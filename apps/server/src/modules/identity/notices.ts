import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Db, now, sql, type Trx } from "../../db.ts";
import { AppError } from "../../errors.ts";
import { change, idParam, languageOf, signedIn } from "../../http.ts";
import { CHANNELS, type Channel, DEFAULT_CHANNELS, TOPICS, type Topic } from "../../notify.ts";
import { noticeText } from "../../templates.ts";

const PAGE = 50;

export function notices(app: FastifyInstance) {
  const { db } = app;

  app.get("/me/notifications", async (request) => {
    const person = signedIn(request);
    const { after } = z.object({ after: z.uuid().optional() }).parse(request.query);
    const own = db.selectFrom("notification").where("accountId", "=", person.id).where("channel", "=", "site");
    const [items, { unread }] = await Promise.all([
      own
        .select(["id", "topic", "template", "data", "createdAt", "readAt"])
        .$if(after !== undefined, (query) =>
          query.where(
            sql<boolean>`(created_at, id) < (select created_at, id from notification where id = ${after!} and account_id = ${person.id})`,
          ),
        )
        .orderBy("createdAt", "desc")
        .orderBy("id", "desc")
        .limit(PAGE + 1)
        .execute(),
      // Counted apart, as unread notices may be older than the listed ones.
      own.where("readAt", "is", null).select(sql<number>`count(*)::int`.as("unread")).executeTakeFirstOrThrow(),
    ]);
    return {
      next: items.length > PAGE ? items[PAGE - 1]!.id : null,
      items: items.slice(0, PAGE).map((item) => ({ ...item, text: noticeText(item.template, languageOf(request)) })),
      unread,
    };
  });

  app.post("/me/notifications/:id/read", { config: { who: "leaving" } }, async (request, reply) => {
    const { id } = idParam.parse(request.params);
    await change(request, async (trx, person) => {
      const found = await trx
        .updateTable("notification")
        .set({ readAt: sql`coalesce(read_at, now())` })
        .where("id", "=", id)
        .where("accountId", "=", person.id)
        .where("channel", "=", "site")
        .returning("id")
        .executeTakeFirst();
      if (!found) throw new AppError("NOT_FOUND");
    });
    return reply.status(204).send();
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

  const topicsOf = async (accountId: string, from: Db | Trx = db) => {
    const saved = await from.selectFrom("notificationChoice").where("accountId", "=", accountId).selectAll().execute();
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
          .max(TOPICS.length * CHANNELS.length)
          .refine(
            (all) => new Set(all.map(({ topic, channel }) => `${topic}:${channel}`)).size === all.length,
            "Name each choice once",
          ),
      })
      .parse(request.body);
    if (choices.some((choice) => choice.topic === "security" && choice.channel === "site" && !choice.enabled)) {
      throw refused("Security notices stay on", "security_notices");
    }
    await change(request, async (trx, person) => {
      // Two requests at once must not each switch off one of the last two ways.
      await trx.selectFrom("account").where("id", "=", person.id).select("id").forUpdate().executeTakeFirstOrThrow();
      await trx
        .insertInto("notificationChoice")
        .values(choices.map((choice) => ({ ...choice, accountId: person.id })))
        .onConflict((conflict) =>
          conflict
            .columns(["accountId", "topic", "channel"])
            .doUpdateSet((eb) => ({ enabled: eb.ref("excluded.enabled") })),
        )
        .execute();
      const switchedOff = choices.some(
        (choice) => choice.topic === "security" && ["sms", "email"].includes(choice.channel) && !choice.enabled,
      );
      if (!switchedOff) return;
      const { topics } = await topicsOf(person.id, trx);
      // The addresses themselves are closed to the program. Only their owner gets them, through this function.
      const { rows } = await sql<{ phone: boolean; email: boolean }>`
        select phone is not null as phone, email is not null as email from own_contact()`.execute(trx);
      const reachable =
        (rows[0]?.phone && topics.security!.includes("sms")) || (rows[0]?.email && topics.security!.includes("email"));
      if (!reachable) throw refused("Keep SMS or email on for security notices", "security_channel");
    });
    return topicsOf(signedIn(request).id);
  });
}

const refused = (message: string, code: string) =>
  new AppError("BAD_REQUEST", { fields: { security: message }, problems: { security: { code } } });
