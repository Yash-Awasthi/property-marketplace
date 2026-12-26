import { bySystem } from "./acting.ts";
import { sql, type Trx } from "./db.ts";
import { DIRECT } from "./templates.ts";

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
 * Goes out by one of SMS or email, whichever the person has. A legal order is a security notice and keeps both.
 * confirm_available is the question about availability under its earlier name.
 */
export const oneMessage = (template: string) =>
  template === "new_sign_in" ||
  template === "confirm_available" ||
  (DIRECT.has(template) && template !== "legal_order");

/** Whether it is night for this account now, by its own hours. */
export const quietNow = (account: string) => {
  const from = sql.raw(`${account}.quiet_from`);
  const to = sql.raw(`${account}.quiet_to`);
  const hour = sql`extract(hour from now() at time zone 'Asia/Kolkata')`;
  return sql<boolean>`case when ${from} = ${to} then false
    when ${from} < ${to} then ${hour} >= ${from} and ${hour} < ${to}
    else ${hour} >= ${from} or ${hour} < ${to} end`;
};

/** The dedupe key of a sign-in notice is the new session. The device is the browser's own description. */
async function knownDevice(trx: Trx, session: string): Promise<boolean> {
  const { rows } = await sql`
    select 1 from session mine join session old
      on old.account_id = mine.account_id and old.id <> mine.id and old.device is not distinct from mine.device
    where mine.id = ${session} limit 1`.execute(trx);
  return rows.length > 0;
}

/**
 * Saves a notice for each chosen channel. The worker sends the ones that leave the site.
 * The same dedupe key never makes a second notice. Never put private text in data.
 */
export const notify = bySystem(saveNotice);
async function saveNotice(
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
  if (template === "new_sign_in" && (await knownDevice(trx, dedupe))) return;
  const choice = (channel: Channel) => choices.find((found) => found.channel === channel)?.enabled;
  let chosen = CHANNELS.filter((channel) => choice(channel) ?? DEFAULT_CHANNELS[topic].includes(channel));
  if (oneMessage(template)) {
    // Without a choice of their own: one row, and the sender takes the other way if this one has no address.
    const ways: Channel[] = template === "new_sign_in" ? ["email", "sms"] : ["sms", "email"];
    const asked = ways.filter((way) => choice(way));
    const first = ways.find((way) => choice(way) !== false);
    chosen = [...chosen.filter((channel) => !ways.includes(channel)), ...(asked.length || !first ? asked : [first])];
  }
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

/** To every administrator but the one it is about. */
export const tellAdmins = bySystem(
  async (trx: Trx, template: string, dedupe: string, data: Record<string, unknown> = {}, about = ""): Promise<void> => {
    const { rows } = await sql<{ id: string }>`select a.id from account_role r join account a on a.id = r.account_id
      where r.role = 'admin' and a.status = 'active' and a.id::text <> ${about}`.execute(trx);
    for (const { id } of rows) await notify(trx, id, "offers", template, dedupe, data);
  },
);
