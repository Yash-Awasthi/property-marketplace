import * as webpush from "web-push";
import { decrypt } from "./crypto.ts";
import { type Db, now, sql, type Trx } from "./db.ts";
import { env } from "./env.ts";
import { DEFAULT_CHANNELS, oneMessage, type Topic } from "./notify.ts";
import { type Delivery, deliverText } from "./sms.ts";
import { noticeText } from "./templates.ts";

export type { Delivery };

type Notice = { accountId: string; channel: string; template: string };

const pushReady = Boolean(env.PUSH_PUBLIC_KEY && env.PUSH_PRIVATE_KEY);
if (pushReady) {
  webpush.setVapidDetails(
    env.SITE_URL.startsWith("https") ? env.SITE_URL : "https://localhost",
    env.PUSH_PUBLIC_KEY!,
    env.PUSH_PRIVATE_KEY!,
  );
}

async function push(db: Db, accountId: string, message: { text: string; url: string }): Promise<Delivery> {
  if (!pushReady) return "not_set_up";
  const targets = await db
    .selectFrom("pushSubscription")
    .where("accountId", "=", accountId)
    .select(["endpoint", "keys"])
    .execute();
  let result: Delivery = "no_address";
  for (const { endpoint, keys } of targets) {
    try {
      await webpush.sendNotification(
        { endpoint, keys: keys as { p256dh: string; auth: string } },
        JSON.stringify({ title: env.SITE_NAME, ...message }),
        { TTL: 86_400, timeout: 10_000 },
      );
      result = "sent";
    } catch (error) {
      const { statusCode, name } = error as { statusCode?: number; name: string };
      // The person removed the permission or the browser is gone.
      if (statusCode === 404 || statusCode === 410) {
        await db.deleteFrom("pushSubscription").where("endpoint", "=", endpoint).execute();
      } else {
        // One broken subscription must not keep the message from the other browsers.
        console.error("browser notice not sent", statusCode ?? name);
        if (result !== "sent") result = "failed";
      }
    }
  }
  return result;
}

/** May this notice use the other of SMS and email? Not if it has a row of its own or the person turned it off. */
async function mayUse(db: Db, notice: Notice, other: "sms" | "email", first: Delivery): Promise<boolean> {
  const single = oneMessage(notice.template);
  if (!single && !(other === "email" && first === "not_set_up")) return false;
  const row = await db
    .selectFrom("notification")
    .leftJoin("notificationChoice as choice", (join) =>
      join
        .onRef("choice.accountId", "=", "notification.accountId")
        .onRef("choice.topic", "=", "notification.topic")
        .on("choice.channel", "=", other),
    )
    .where("notification.accountId", "=", notice.accountId)
    .where("notification.template", "=", notice.template)
    .where("notification.channel", "=", notice.channel)
    .select(["notification.topic", "choice.enabled"])
    .orderBy("notification.createdAt", "desc")
    .limit(1)
    .executeTakeFirst();
  if (!row) return single;
  if (row.enabled !== null) return false;
  return single || !DEFAULT_CHANNELS[row.topic as Topic]?.includes(other);
}

/**
 * Hands one notice to its supplier, in the person's language for notices. Call it outside of a transaction
 * and save the answer.
 */
export async function deliver(db: Db, notice: Notice): Promise<Delivery> {
  const account = await db
    .selectFrom("account")
    .where("id", "=", notice.accountId)
    .select(["status", "phoneEncrypted", "emailEncrypted", "language", "noticeLanguage"])
    .executeTakeFirst();
  if (!account) return "no_address";
  const language = account.noticeLanguage ?? account.language;
  const text = noticeText(notice.template, language);
  if (notice.channel === "browser") {
    return push(db, notice.accountId, { text, url: `/${language}/account/notices` });
  }
  if (account.status !== "active" && account.status !== "restricted") return "no_address";

  // The notice to a broker's owner has the same name as the SMS to a number, but other words.
  const kind = notice.template === "broker_request" ? "broker_request_notice" : notice.template;
  const by = async (channel: "sms" | "email"): Promise<Delivery> => {
    const address = channel === "sms" ? account.phoneEncrypted : account.emailEncrypted;
    return address ? deliverText(decrypt(address), text, kind, language) : "no_address";
  };
  const channel = notice.channel === "sms" ? "sms" : "email";
  const other = channel === "sms" ? "email" : "sms";
  const result = await by(channel);
  if (result === "sent" || result === "failed" || !(await mayUse(db, notice, other, result))) return result;
  const second = await by(other);
  return second === "no_address" ? result : second;
}

/**
 * For the caller that marks the row as sent before the call, in the same transaction. It throws when a try
 * failed. Where no try can succeed, it takes the mark back and saves why.
 */
export async function sendOutside(trx: Trx, notice: Notice & { text?: string; url?: string }): Promise<void> {
  const result = await deliver(trx, notice);
  if (result === "failed") throw new Error(result);
  await trx
    .updateTable("notification")
    .set(
      result === "sent"
        ? { result, handedOverAt: now }
        : // Far in the future: not picked again, and not counted as given up.
          { result, sentAt: null, nextTryAt: sql`'infinity'::timestamptz` },
    )
    .where("accountId", "=", notice.accountId)
    .where("channel", "=", notice.channel)
    .where("template", "=", notice.template)
    // now() is the same for the whole transaction, so only the row that was just marked matches.
    .where("sentAt", "=", now)
    .execute();
}
