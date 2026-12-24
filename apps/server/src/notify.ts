import type { Trx } from "./db.ts";

export type Topic = "security" | "messages" | "visits" | "offers" | "alerts" | "complaints";
export type Channel = "site" | "browser" | "email" | "sms";

export const TOPICS: Topic[] = ["security", "messages", "visits", "offers", "alerts", "complaints"];
export const CHANNELS: Channel[] = ["site", "browser", "email", "sms"];

/** Channels used until a person chooses. Text messages cost money and interrupt, so few use them. */
export const DEFAULT_CHANNELS: Record<Topic, Channel[]> = {
  security: ["site", "sms", "email"],
  messages: ["site", "browser"],
  visits: ["site", "browser", "sms"],
  offers: ["site", "browser"],
  alerts: ["site", "browser"],
  complaints: ["site", "browser"],
};

/**
 * Saves a notice for each chosen channel. The worker sends the ones that leave the site.
 * The same dedupe key never makes a second notice. Never put private text in data.
 */
export async function notify(
  trx: Trx,
  accountId: string,
  topic: Topic,
  template: string,
  dedupe: string,
  data: Record<string, unknown> = {},
): Promise<void> {
  const choices = await trx
    .selectFrom("notificationChoice")
    .where("accountId", "=", accountId)
    .where("topic", "=", topic)
    .select(["channel", "enabled"])
    .execute();
  const chosen = CHANNELS.filter(
    (channel) =>
      choices.find((choice) => choice.channel === channel)?.enabled ?? DEFAULT_CHANNELS[topic].includes(channel),
  );
  if (!chosen.length) return;
  await trx
    .insertInto("notification")
    .values(
      chosen.map((channel) => ({
        accountId: accountId,
        topic,
        template,
        channel,
        dedupeKey: dedupe,
        data: JSON.stringify(data),
        sentAt: channel === "site" ? new Date() : null,
      })),
    )
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
